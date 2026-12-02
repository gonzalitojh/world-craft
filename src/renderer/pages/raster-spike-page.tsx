/**
 * Laboratorio raster del spike #161.
 *
 * Página interna accesible solo por `#/internal/raster-spike`. Compara Canvas 2D
 * y WebGL2 con escenas deterministas, dibuja sobre el canvas activo y publica el
 * informe completo en el DOM para que Playwright pueda contrastarlo. No usa IPC,
 * red, assets ni persistencia.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';

import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Panel,
  SelectField,
  TextField,
} from '../components';
import { useI18n } from '../i18n/provider';
import type {
  RasterExportScale,
  RasterLabelOperation,
  RasterPoint,
} from '../raster-spike/contracts';
import { planPngExport } from '../raster-spike/export-plan';
import { documentToScreen, screenToDocument } from '../raster-spike/geometry';
import {
  buildRasterMetricRows,
  failedMetricRows,
  isLatencyRow,
  rasterVerdict,
  referenceLabel,
  type RasterMetricRow,
} from '../raster-spike/metrics';
import {
  RASTER_SCENE_COLORS,
  RASTER_LABEL_FONT_FAMILY,
} from '../raster-spike/paint';
import {
  useRasterSpike,
  type RasterSpikeRuntime,
  type RasterSpikeTool,
} from '../raster-spike/use-raster-spike';
import '../styles/raster-spike.css';

/** Propiedades de la página; el runtime permite inyectar un motor falso. */
export interface RasterSpikePageProps {
  readonly runtime?: Partial<RasterSpikeRuntime> | undefined;
}

const SIZE_OPTIONS = [2_048, 4_096] as const;
const TOOL_IDS: readonly RasterSpikeTool[] = [
  'brush',
  'stamp',
  'path',
  'label',
];
type StrokeDatasetId = 'strokes-1k' | 'strokes-2k' | 'strokes-5k';
const DATASET_IDS: readonly StrokeDatasetId[] = [
  'strokes-1k',
  'strokes-2k',
  'strokes-5k',
];
const DATASET_COUNTS: Readonly<Record<StrokeDatasetId, number>> = {
  'strokes-1k': 1_000,
  'strokes-2k': 2_000,
  'strokes-5k': 5_000,
};

function ZoomInIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M9 4v10M4 9h10M14.5 14.5 18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        cx="9"
        cy="9"
        r="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function ZoomOutIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M4 9h10M14.5 14.5 18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        cx="9"
        cy="9"
        r="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function FitIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface ToolIconProps {
  readonly tool: RasterSpikeTool;
}

function ToolIcon({ tool }: ToolIconProps) {
  const path =
    tool === 'brush'
      ? 'M4 16c2.5-.5 4-2 4.5-4.5L15 5l2 2-6.5 6.5C10 16 8.5 17.5 6 18l-2-2z'
      : tool === 'stamp'
        ? 'M5 15h10M7 12h6l1-3H6l1 3zM8 7h4l1 2H7l1-2z'
        : tool === 'path'
          ? 'M3 15c3-1 4-8 7-8s4 6 7 6'
          : 'M4 6h12M10 6v9M10 15l-3-3M10 15l3-3';

  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface MetricValueProps {
  readonly row: RasterMetricRow;
  readonly messages: ReturnType<typeof useI18n>['messages'];
  readonly formats: ReturnType<typeof useI18n>['formats'];
  readonly reference: string;
}

function MetricValue({
  row,
  messages,
  formats,
  reference,
}: MetricValueProps): ReactNode {
  if (row.id === 'reference') {
    return reference;
  }

  const unknown = messages.rasterSpike.metrics.unknown;
  const ms = (value: number | null): string =>
    value === null
      ? unknown
      : `${formats.formatNumber(value, {
          maximumFractionDigits: 1,
          minimumFractionDigits: 1,
        })} ${messages.rasterSpike.metrics.units.ms}`;
  const bytes = (value: number | null): string =>
    value === null ? unknown : formats.formatBytes(value);

  switch (row.id) {
    case 'load':
    case 'undo':
      return ms(row.values[0] ?? null);
    case 'preview':
    case 'commit':
      return `${ms(row.values[0] ?? null)} · ${
        messages.rasterSpike.metrics.cpu
      } ${ms(row.values[1] ?? null)}`;
    case 'pan':
      return `${ms(row.values[0] ?? null)} · ${
        row.values[1] === null || row.values[1] === undefined
          ? unknown
          : `${formats.formatNumber(row.values[1], {
              maximumFractionDigits: 0,
            })} ${messages.rasterSpike.metrics.units.fps}`
      }`;
    case 'longTasks':
      return row.values[0] === null || row.values[0] === undefined
        ? unknown
        : formats.formatNumber(row.values[0], {
            maximumFractionDigits: 0,
          });
    case 'memory':
      return `${messages.rasterSpike.metrics.labels.peak} ${bytes(
        row.values[0] ?? null,
      )} · ${messages.rasterSpike.metrics.labels.incremental} ${bytes(
        row.values[1] ?? null,
      )}`;
    case 'json':
    case 'svg':
      return bytes(row.values[0] ?? null);
    case 'png': {
      const labels = [
        messages.rasterSpike.export.png1x,
        messages.rasterSpike.export.png2x,
        messages.rasterSpike.export.png4x,
      ];

      return row.values
        .map((value, index) => `${labels[index] ?? ''}: ${ms(value)}`)
        .join(' · ');
    }
    default:
      return unknown;
  }
}

function toolLabel(
  tool: RasterSpikeTool,
  messages: ReturnType<typeof useI18n>['messages'],
): string {
  return tool === 'brush'
    ? messages.rasterSpike.controls.tools.brush
    : tool === 'stamp'
      ? messages.rasterSpike.controls.tools.stamp
      : tool === 'path'
        ? messages.rasterSpike.controls.tools.path
        : messages.rasterSpike.controls.tools.annotation;
}

function exportReason(
  reason: string | null,
  messages: ReturnType<typeof useI18n>['messages'],
): string {
  switch (reason) {
    case 'pixel-budget':
      return messages.rasterSpike.export.reasons['pixel-budget'];
    case 'byte-budget':
      return messages.rasterSpike.export.reasons['byte-budget'];
    case 'encoding-failed':
      return messages.rasterSpike.export.reasons['encoding-failed'];
    case 'unsupported':
      return messages.rasterSpike.export.reasons.unsupported;
    case 'invalid-state':
      return messages.rasterSpike.export.reasons['invalid-state'];
    default:
      return messages.rasterSpike.export.error;
  }
}

function isOutside(point: RasterPoint, width: number, height: number): boolean {
  return point.x < 0 || point.y < 0 || point.x > width || point.y > height;
}

export function RasterSpikePage({ runtime }: RasterSpikePageProps) {
  const { messages, formats } = useI18n();
  const controller = useRasterSpike({ runtime });
  const {
    preview: previewBrush,
    commitPath: commitPathOperation,
    setCanvas,
    setContainer,
    setTool,
    isEditableTarget,
    undo: undoOperation,
    redo: redoOperation,
    canvas: canvasElement,
  } = controller;
  const [cursor, setCursor] = useState<{
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const [pathPoints, setPathPoints] = useState<readonly RasterPoint[]>([]);
  const pathPointsRef = useRef<readonly RasterPoint[]>([]);
  const [labelDraft, setLabelDraft] = useState<RasterPoint | null>(null);
  const [labelText, setLabelText] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const strokePointsRef = useRef<readonly RasterPoint[]>([]);
  const panRef = useRef<{ readonly x: number; readonly y: number } | null>(
    null,
  );
  const spaceRef = useRef(false);
  const runRef = useRef<HTMLButtonElement | null>(null);
  const stopRef = useRef<HTMLButtonElement | null>(null);
  const lastExport = useRef<
    | { readonly format: 'png'; readonly scale: RasterExportScale }
    | { readonly format: 'svg' }
    | null
  >(null);
  const wasBusy = useRef(false);
  const summaryId = useId();
  const canvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      setCanvas(node);
    },
    [setCanvas],
  );
  const setContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      setContainer(node);
    },
    [setContainer],
  );

  const busy =
    controller.benchmarkState === 'loading' ||
    controller.benchmarkState === 'running';
  const height = Math.round((controller.size * 9) / 16);
  const plan4x = planPngExport({
    width: controller.size,
    height,
    scale: 4,
  });
  const blocked4x = !plan4x.allowed;
  const verdict = controller.benchmarkStale
    ? 'pending'
    : rasterVerdict(controller.benchmarkReport);
  const verdictLabel =
    verdict === 'go'
      ? messages.rasterSpike.metrics.verdict.go
      : verdict === 'conditional-go'
        ? messages.rasterSpike.metrics.verdict.conditional
        : verdict === 'no-go'
          ? messages.rasterSpike.metrics.verdict.noGo
          : messages.rasterSpike.metrics.verdict.pending;
  const metricRows = buildRasterMetricRows(controller.benchmarkReport);
  const failedRows = failedMetricRows(metricRows);
  const failedRowsText = formats.formatList(
    failedRows.map((id) => messages.rasterSpike.metrics.rows[id]),
  );
  const onlyLatencyFailures = failedRows.every((id) => isLatencyRow(id));
  const verdictReason =
    verdict === 'go'
      ? messages.rasterSpike.metrics.verdict.reason.go
      : verdict === 'conditional-go'
        ? onlyLatencyFailures
          ? messages.rasterSpike.metrics.verdict.reason.conditional(
              failedRowsText,
            )
          : messages.rasterSpike.metrics.verdict.reason.soft(failedRowsText)
        : verdict === 'no-go'
          ? messages.rasterSpike.metrics.verdict.reason.noGo
          : messages.rasterSpike.metrics.verdict.reason.pending;
  const reference = referenceLabel(
    controller.engineKind,
    messages.rasterSpike.controls.engine[controller.engineKind],
    controller.benchmarkArtifact?.environment.renderer ??
      controller.webglAvailability.renderer ??
      null,
    messages.rasterSpike.controls.resolution[
      controller.size === 4_096 ? 'r4096' : 'r2048'
    ],
  );
  const summary = messages.rasterSpike.canvas.summary(
    formats.formatNumber(controller.statistics.byLayer.terrain),
    formats.formatNumber(controller.statistics.byLayer.water),
    formats.formatNumber(controller.statistics.stamps),
    formats.formatNumber(
      controller.statistics.brushes + controller.statistics.paths,
    ),
    formats.formatNumber(controller.statistics.labels),
  );
  const exportLabel = controller.exportResult
    ? controller.exportResult.format === 'png'
      ? controller.exportResult.scale === 1
        ? messages.rasterSpike.export.png1x
        : controller.exportResult.scale === 2
          ? messages.rasterSpike.export.png2x
          : messages.rasterSpike.export.png4x
      : messages.rasterSpike.export.svg
    : '';

  const clearInteractions = useCallback((): void => {
    pathPointsRef.current = [];
    setPathPoints([]);
    setLabelDraft(null);
    setLabelText('');
    setDrawing(false);
    strokePointsRef.current = [];
    previewBrush(null);
    setCursor(null);
  }, [previewBrush]);

  const commitPath = useCallback((): void => {
    if (pathPointsRef.current.length > 0) {
      commitPathOperation(pathPointsRef.current);
    }

    pathPointsRef.current = [];
    setPathPoints([]);
  }, [commitPathOperation]);

  const focusCanvas = useCallback((): void => {
    canvasElement?.focus();
  }, [canvasElement]);

  const changeTool = useCallback(
    (tool: RasterSpikeTool): void => {
      setTool(tool);

      if (tool !== 'brush') {
        previewBrush(null);
      }

      if (tool !== 'label') {
        setLabelDraft(null);
        setLabelText('');
      }
    },
    [previewBrush, setTool],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) {
        return;
      }

      if (event.code === 'Space') {
        if (!isEditableTarget(event.target)) {
          spaceRef.current = true;
          event.preventDefault();
        }
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      if (event.key === 'Escape') {
        clearInteractions();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();

        if (event.shiftKey) {
          redoOperation();
        } else {
          undoOperation();
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const tool = TOOL_IDS[Number(event.key) - 1];

      if (tool !== undefined) {
        changeTool(tool);
      }
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') {
        spaceRef.current = false;
      }
    };

    const handleBlur = (): void => {
      spaceRef.current = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [
    changeTool,
    clearInteractions,
    isEditableTarget,
    redoOperation,
    undoOperation,
  ]);

  useEffect(() => {
    if (busy) {
      stopRef.current?.focus();
    } else if (wasBusy.current) {
      runRef.current?.focus();
    }

    wasBusy.current = busy;
  }, [busy]);

  const toDocumentPoint = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>): RasterPoint => {
      const rect = event.currentTarget.getBoundingClientRect();
      return screenToDocument(controller.camera, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    },
    [controller.camera],
  );

  const setPointer = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>): void => {
      const rect = event.currentTarget.getBoundingClientRect();
      setCursor({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    },
    [],
  );

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    if (busy) {
      return;
    }

    setPointer(event);

    if (event.button === 1 || spaceRef.current) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      panRef.current = { x: event.clientX, y: event.clientY };
      return;
    }

    if (event.button !== 0) {
      return;
    }

    const point = toDocumentPoint(event);
    event.currentTarget.setPointerCapture(event.pointerId);

    switch (controller.tool) {
      case 'brush':
        strokePointsRef.current = [point];
        setDrawing(true);
        controller.preview(point);
        break;
      case 'stamp':
        controller.commitStamp(point);
        break;
      case 'path': {
        const next = [...pathPointsRef.current, point];
        pathPointsRef.current = next;
        setPathPoints(next);
        break;
      }
      case 'label':
        setLabelDraft(point);
        setLabelText('');
        break;
    }
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    setPointer(event);

    if (panRef.current !== null) {
      const deltaX = event.clientX - panRef.current.x;
      const deltaY = event.clientY - panRef.current.y;
      panRef.current = { x: event.clientX, y: event.clientY };
      controller.pan(deltaX, deltaY);
      return;
    }

    if (busy) {
      return;
    }

    const point = toDocumentPoint(event);

    if (
      isOutside(point, controller.document.width, controller.document.height)
    ) {
      return;
    }

    if (controller.tool === 'brush') {
      if (drawing) {
        const next = [...strokePointsRef.current, point];
        strokePointsRef.current = next;
      }

      controller.preview(point);
    }
  };

  const handlePointerUp = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    if (panRef.current !== null) {
      panRef.current = null;
      return;
    }

    if (controller.tool === 'brush' && drawing) {
      controller.commitBrush(strokePointsRef.current);
      strokePointsRef.current = [];
      setDrawing(false);
      controller.preview(null);
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handlePointerLeave = (): void => {
    setCursor(null);

    if (!drawing) {
      controller.preview(null);
    }
  };

  const handleWheel = (event: ReactWheelEvent<HTMLCanvasElement>): void => {
    if (busy) {
      return;
    }

    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    controller.zoomAt(Math.exp(-event.deltaY * 0.0015), {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  const handleCanvasKeyDown = (
    event: ReactKeyboardEvent<HTMLCanvasElement>,
  ): void => {
    if (event.key === 'Escape') {
      clearInteractions();
      return;
    }

    if (event.key === 'Enter' && controller.tool === 'path') {
      event.preventDefault();
      commitPath();
      return;
    }

    if (event.key === '0') {
      event.preventDefault();
      controller.fit();
      return;
    }

    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      controller.zoomBy(1.2);
      return;
    }

    if (event.key === '-') {
      event.preventDefault();
      controller.zoomBy(1 / 1.2);
      return;
    }

    if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 80 : 32;

      if (event.key === 'ArrowLeft') {
        controller.pan(-step, 0);
      } else if (event.key === 'ArrowRight') {
        controller.pan(step, 0);
      } else if (event.key === 'ArrowUp') {
        controller.pan(0, -step);
      } else {
        controller.pan(0, step);
      }
    }
  };

  const submitLabel = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (labelDraft === null || labelText.trim().length === 0) {
      return;
    }

    controller.commitLabel(labelDraft, labelText);
    setLabelDraft(null);
    setLabelText('');
    focusCanvas();
  };

  const pathScreenPoints = pathPoints
    .map((point) => documentToScreen(controller.camera, point))
    .map((point) => `${point.x},${point.y}`)
    .join(' ');

  const labelEditorScreen =
    labelDraft === null
      ? null
      : documentToScreen(controller.camera, labelDraft);
  const labelEditorLeft =
    labelEditorScreen === null
      ? 0
      : Math.min(
          Math.max(labelEditorScreen.x, 150),
          Math.max(150, controller.viewport.width - 150),
        );
  const labelEditorTop =
    labelEditorScreen === null
      ? 0
      : Math.min(
          Math.max(labelEditorScreen.y, 80),
          Math.max(80, controller.viewport.height - 120),
        );

  const annotations = useMemo(
    () =>
      controller.annotations.map((annotation) => {
        const screen = documentToScreen(controller.camera, {
          x: annotation.x,
          y: annotation.y,
        });

        return { annotation, screen };
      }),
    [controller.annotations, controller.camera],
  );

  const exportControl = (
    <div
      className="wc-raster-spike__control wc-raster-spike__export"
      role="group"
      data-control="export"
      aria-label={messages.rasterSpike.export.title}
    >
      <p className="wc-raster-spike__group-label">
        {messages.rasterSpike.export.title}
      </p>
      <div className="wc-raster-spike__segmented">
        {([1, 2, 4] as const).map((scale) => {
          const plan = planPngExport({
            width: controller.size,
            height,
            scale,
          });
          const label =
            scale === 1
              ? messages.rasterSpike.export.png1x
              : scale === 2
                ? messages.rasterSpike.export.png2x
                : messages.rasterSpike.export.png4x;

          return (
            <Button
              key={scale}
              variant="ghost"
              size="sm"
              data-testid={`raster-spike-export-png-${scale}x`}
              disabled={
                busy || controller.exportState === 'loading' || !plan.allowed
              }
              onClick={() => {
                lastExport.current = { format: 'png', scale };
                void controller.exportPng(scale as RasterExportScale);
              }}
            >
              {label}
            </Button>
          );
        })}
        <Button
          variant="ghost"
          size="sm"
          data-testid="raster-spike-export-svg"
          disabled={busy || controller.exportState === 'loading'}
          onClick={() => {
            lastExport.current = { format: 'svg' };
            void controller.exportSvg();
          }}
        >
          {messages.rasterSpike.export.svg}
        </Button>
      </div>
      {blocked4x ? (
        <p className="wc-raster-spike__hint wc-raster-spike__blocked">
          {messages.rasterSpike.export.blocked}
        </p>
      ) : null}
      {controller.exportState === 'loading' ? (
        <p className="wc-raster-spike__export-status" role="status">
          {messages.rasterSpike.export.loading}
        </p>
      ) : controller.exportState === 'done' &&
        controller.exportResult !== null ? (
        <p
          className="wc-raster-spike__export-status"
          role="status"
          data-testid="raster-spike-export-status"
        >
          {messages.rasterSpike.export.done(
            exportLabel,
            formats.formatBytes(controller.exportResult.bytes ?? 0),
            formats.formatNumber(controller.exportResult.ms, {
              maximumFractionDigits: 0,
            }),
          )}
        </p>
      ) : controller.exportState === 'error' ? (
        <p
          className="wc-raster-spike__export-status wc-raster-spike__export-error"
          role="alert"
        >
          {controller.exportResult?.bytes === null ||
          controller.exportResult?.bytes === undefined
            ? exportReason(controller.exportError, messages)
            : messages.rasterSpike.export.failed(
                exportReason(controller.exportError, messages),
                formats.formatBytes(controller.exportResult.bytes),
              )}{' '}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const action = lastExport.current;

              if (action === null) {
                return;
              }

              if (action.format === 'png') {
                void controller.exportPng(action.scale);
              } else {
                void controller.exportSvg();
              }
            }}
          >
            {messages.rasterSpike.export.retry}
          </Button>
        </p>
      ) : null}
    </div>
  );

  return (
    <div
      className={
        busy
          ? 'wc-page wc-raster-spike wc-raster-spike--busy'
          : 'wc-page wc-raster-spike'
      }
      data-testid="raster-spike"
      data-engine={controller.engineKind}
      data-resolution={controller.size}
      data-benchmark={controller.benchmarkState}
      data-verdict={verdict}
      data-dataset={controller.datasetKey}
      data-stamps={controller.statistics.stamps}
      data-webgl2={controller.webglAvailability.status}
      data-export={controller.exportState}
      data-stale={controller.benchmarkStale ? 'true' : 'false'}
    >
      <section className="wc-raster-spike__banner">
        <div className="wc-raster-spike__banner-copy">
          <Badge tone="warning">{messages.rasterSpike.banner.badge}</Badge>
          <p>{messages.rasterSpike.banner.text}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            window.location.hash = '';
          }}
        >
          {messages.rasterSpike.banner.back}
        </Button>
      </section>

      <section
        className="wc-raster-spike__controls"
        aria-label={messages.rasterSpike.controls.title}
      >
        <div className="wc-raster-spike__control-row">
          <div
            className="wc-raster-spike__control"
            data-control="engine"
            data-testid="raster-spike-engine"
          >
            <SelectField
              label={messages.rasterSpike.controls.engine.label}
              value={controller.engineKind}
              disabled={busy}
              options={[
                {
                  value: 'canvas2d',
                  label: messages.rasterSpike.controls.engine.canvas2d,
                },
                {
                  value: 'webgl2',
                  label: controller.webglAvailable
                    ? messages.rasterSpike.controls.engine.webgl2
                    : `${messages.rasterSpike.controls.engine.webgl2} ${messages.rasterSpike.controls.engine.unavailable}`,
                  disabled: !controller.webglAvailable,
                },
              ]}
              hint={
                controller.webglAvailable
                  ? undefined
                  : messages.rasterSpike.controls.engine.hint
              }
              onChange={(event) => {
                controller.setEngineKind(
                  event.currentTarget.value === 'webgl2'
                    ? 'webgl2'
                    : 'canvas2d',
                );
              }}
            />
          </div>

          <div
            className="wc-raster-spike__control"
            data-control="resolution"
            data-testid="raster-spike-resolution"
          >
            <SelectField
              label={messages.rasterSpike.controls.resolution.label}
              value={String(controller.size)}
              disabled={busy}
              options={SIZE_OPTIONS.map((size) => ({
                value: String(size),
                label:
                  messages.rasterSpike.controls.resolution[
                    size === 4_096 ? 'r4096' : 'r2048'
                  ],
              }))}
              onChange={(event) => {
                controller.setSize(Number(event.currentTarget.value));
              }}
            />
          </div>

          <div
            className="wc-raster-spike__control wc-raster-spike__control--wide"
            role="group"
            data-control="dataset"
            aria-label={messages.rasterSpike.controls.dataset.label}
          >
            <p className="wc-raster-spike__group-label">
              {messages.rasterSpike.controls.dataset.label}
            </p>
            <div className="wc-raster-spike__segmented">
              {DATASET_IDS.map((id) => (
                <Button
                  key={id}
                  variant={controller.sceneId === id ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={controller.sceneId === id}
                  data-testid={`raster-spike-dataset-${DATASET_COUNTS[id]}`}
                  disabled={busy}
                  onClick={() => {
                    controller.setSceneId(id);
                  }}
                >
                  {messages.rasterSpike.controls.dataset.strokes(
                    formats.formatNumber(DATASET_COUNTS[id]),
                  )}
                </Button>
              ))}
              <Button
                variant={controller.stampsOn ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={controller.stampsOn}
                data-testid="raster-spike-stamps-10000"
                disabled={busy}
                onClick={() => {
                  controller.setStampsOn(!controller.stampsOn);
                }}
              >
                {messages.rasterSpike.controls.dataset.stamps}
              </Button>
            </div>
            <p className="wc-raster-spike__hint">
              {messages.rasterSpike.controls.dataset.additiveHint}
            </p>
          </div>

          {exportControl}

          <div
            className="wc-raster-spike__control wc-raster-spike__control--tools"
            role="group"
            data-control="tools"
            aria-label={messages.rasterSpike.controls.tools.label}
          >
            <p className="wc-raster-spike__group-label">
              {messages.rasterSpike.controls.tools.label}
            </p>
            <div className="wc-raster-spike__segmented">
              {TOOL_IDS.map((tool) => (
                <Button
                  key={tool}
                  variant={controller.tool === tool ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={controller.tool === tool}
                  data-testid={`raster-spike-tool-${tool}`}
                  disabled={busy}
                  onClick={() => {
                    changeTool(tool);
                  }}
                >
                  <span aria-hidden="true">
                    <ToolIcon tool={tool} />
                  </span>{' '}
                  {toolLabel(tool, messages)}
                </Button>
              ))}
            </div>
            <p className="wc-raster-spike__hint">
              {messages.rasterSpike.controls.tools.hint}
            </p>
          </div>

          <div
            className="wc-raster-spike__control wc-raster-spike__control--history"
            role="group"
            data-control="history"
            aria-label={messages.rasterSpike.controls.history.label}
          >
            <p className="wc-raster-spike__group-label">
              {messages.rasterSpike.controls.history.label}
            </p>
            <div className="wc-raster-spike__segmented">
              <Button
                variant="ghost"
                size="sm"
                data-testid="raster-spike-undo"
                disabled={busy || !controller.canUndo}
                onClick={controller.undo}
              >
                {messages.rasterSpike.controls.history.undo}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-testid="raster-spike-redo"
                disabled={busy || !controller.canRedo}
                onClick={controller.redo}
              >
                {messages.rasterSpike.controls.history.redo}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-testid="raster-spike-clear"
                disabled={busy || !controller.canUndo}
                onClick={controller.clear}
              >
                {messages.rasterSpike.controls.history.clear}
              </Button>
            </div>
          </div>

          <div
            className="wc-raster-spike__control wc-raster-spike__run"
            data-control="run"
          >
            {busy ? (
              <Button
                ref={stopRef}
                variant="danger"
                data-testid="raster-spike-stop"
                onClick={controller.stopBenchmark}
              >
                {messages.rasterSpike.controls.stop}
              </Button>
            ) : (
              <Button
                ref={runRef}
                variant="primary"
                data-testid="raster-spike-run"
                onClick={() => {
                  void controller.runBenchmark();
                }}
              >
                {messages.rasterSpike.controls.run}
              </Button>
            )}
            <p
              className="wc-raster-spike__live"
              role="status"
              aria-live="polite"
              data-testid="raster-spike-live"
            >
              {controller.announcement}
            </p>
          </div>
        </div>
      </section>

      {controller.engineError === 'webgl-lost' ? (
        <section className="wc-alert wc-alert--inline" role="alert">
          <h2 className="wc-alert__title">
            {messages.rasterSpike.states.errorTitle}
          </h2>
          <p>{messages.rasterSpike.states.webglLost}</p>
        </section>
      ) : null}

      {controller.benchmarkState === 'error' ? (
        <section className="wc-alert wc-alert--inline" role="alert">
          <h2 className="wc-alert__title">
            {messages.rasterSpike.states.errorTitle}
          </h2>
          <p>
            {controller.benchmarkError === 'unsupported'
              ? messages.rasterSpike.states.webglUnsupported
              : messages.rasterSpike.states.errorDescription}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              void controller.runBenchmark();
            }}
          >
            {messages.rasterSpike.states.retry}
          </Button>
        </section>
      ) : null}

      <div className="wc-raster-spike__workspace">
        <section
          className="wc-raster-spike__canvas-card"
          aria-labelledby={summaryId}
        >
          <div ref={setContainerRef} className="wc-raster-spike__canvas-frame">
            <canvas
              key={controller.engineKind}
              ref={canvasRef}
              className="wc-raster-spike__canvas"
              data-testid="raster-spike-canvas"
              data-zoom={controller.camera.zoom.toFixed(3)}
              data-strokes={
                controller.statistics.brushes + controller.statistics.paths
              }
              data-stamps={controller.statistics.stamps}
              data-labels={controller.statistics.labels}
              style={{ backgroundColor: RASTER_SCENE_COLORS.background }}
              role="img"
              tabIndex={0}
              aria-label={messages.rasterSpike.canvas.label}
              aria-describedby={summaryId}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={handlePointerLeave}
              onDoubleClick={() => {
                if (!busy && controller.tool === 'path') {
                  commitPath();
                }
              }}
              onWheel={handleWheel}
              onKeyDown={handleCanvasKeyDown}
            />
            <p className="wc-visually-hidden" id={summaryId}>
              {summary}
            </p>

            {controller.empty ? (
              <div className="wc-raster-spike__empty">
                <EmptyState
                  headingLevel={3}
                  title={messages.rasterSpike.canvas.emptyTitle}
                  description={messages.rasterSpike.canvas.emptyDescription}
                />
              </div>
            ) : null}

            <div
              className="wc-raster-spike__annotations-overlay"
              aria-hidden="true"
            >
              {annotations.map(({ annotation, screen }) => (
                <span
                  key={annotation.id}
                  className={
                    annotation.id === controller.selectedAnnotationId
                      ? 'wc-raster-spike__annotation is-selected'
                      : 'wc-raster-spike__annotation'
                  }
                  style={{
                    left: screen.x,
                    top: screen.y,
                    color: annotation.color,
                    fontSize: Math.max(
                      8,
                      annotation.size * controller.camera.zoom,
                    ),
                    fontFamily: RASTER_LABEL_FONT_FAMILY,
                    ...(annotation.halo === ''
                      ? {}
                      : {
                          textShadow: `0 0 3px ${annotation.halo}, 0 0 3px ${annotation.halo}, 1px 1px 0 ${annotation.halo}, -1px -1px 0 ${annotation.halo}`,
                        }),
                  }}
                >
                  {annotation.text}
                </span>
              ))}
            </div>

            {pathScreenPoints.length > 0 ? (
              <svg
                className="wc-raster-spike__path-preview"
                aria-hidden="true"
                width={controller.viewport.width}
                height={controller.viewport.height}
                viewBox={`0 0 ${controller.viewport.width} ${controller.viewport.height}`}
              >
                <polyline
                  points={pathScreenPoints}
                  fill="none"
                  stroke={RASTER_SCENE_COLORS.road}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}

            {cursor !== null && !busy ? (
              <span
                className="wc-raster-spike__cursor"
                style={{
                  left: cursor.x,
                  top: cursor.y,
                  width:
                    controller.tool === 'brush'
                      ? Math.max(
                          12,
                          Math.max(16, controller.size / 32) *
                            controller.camera.zoom,
                        )
                      : 18,
                  height:
                    controller.tool === 'brush'
                      ? Math.max(
                          12,
                          Math.max(16, controller.size / 32) *
                            controller.camera.zoom,
                        )
                      : 18,
                }}
                aria-hidden="true"
              />
            ) : null}

            {labelDraft !== null ? (
              <form
                className="wc-raster-spike__label-editor"
                style={{
                  left: labelEditorLeft,
                  top: labelEditorTop,
                }}
                onSubmit={submitLabel}
                onPointerDown={(event) => {
                  event.stopPropagation();
                }}
              >
                <TextField
                  label={messages.rasterSpike.annotations.fieldLabel}
                  placeholder={
                    messages.rasterSpike.annotations.fieldPlaceholder
                  }
                  hint={messages.rasterSpike.annotations.hint}
                  value={labelText}
                  autoFocus
                  maxLength={120}
                  onChange={(event) => {
                    setLabelText(event.currentTarget.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setLabelDraft(null);
                      setLabelText('');
                      focusCanvas();
                    }
                  }}
                />
                <div className="wc-raster-spike__label-actions">
                  <Button type="submit" size="sm">
                    {messages.rasterSpike.annotations.submit}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setLabelDraft(null);
                      setLabelText('');
                      focusCanvas();
                    }}
                  >
                    {messages.rasterSpike.annotations.cancel}
                  </Button>
                </div>
              </form>
            ) : null}

            <div
              className="wc-raster-spike__measure"
              data-raster-spike-measure-mount
              data-testid="raster-spike-measure"
            >
              {busy ? (
                <div
                  className="wc-raster-spike__measure-bar"
                  role="group"
                  aria-label={messages.rasterSpike.measure.label}
                >
                  <span className="wc-raster-spike__measure-pass">
                    {controller.benchmarkPass === null
                      ? messages.rasterSpike.measure.starting
                      : messages.rasterSpike.measure.pass(
                          String(controller.benchmarkPass.pass),
                          String(controller.benchmarkPass.total),
                        )}
                  </span>
                  <span
                    className="wc-raster-spike__measure-state"
                    aria-hidden="true"
                  >
                    {controller.announcement}
                  </span>
                  <Button
                    variant="danger"
                    size="sm"
                    data-testid="raster-spike-stop-measure"
                    onClick={controller.stopBenchmark}
                  >
                    {messages.rasterSpike.controls.stop}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          <div
            className="wc-raster-spike__view"
            role="group"
            aria-label={messages.rasterSpike.controls.view.label}
          >
            <IconButton
              label={messages.rasterSpike.controls.view.zoomOut}
              icon={<ZoomOutIcon />}
              data-testid="raster-spike-zoom-out"
              disabled={busy}
              onClick={() => {
                controller.zoomBy(1 / 1.2);
              }}
            />
            <IconButton
              label={messages.rasterSpike.controls.view.fit}
              icon={<FitIcon />}
              data-testid="raster-spike-fit"
              disabled={busy}
              onClick={controller.fit}
            />
            <IconButton
              label={messages.rasterSpike.controls.view.zoomIn}
              icon={<ZoomInIcon />}
              data-testid="raster-spike-zoom-in"
              disabled={busy}
              onClick={() => {
                controller.zoomBy(1.2);
              }}
            />
            <span className="wc-raster-spike__view-hint">
              {messages.rasterSpike.controls.view.hint}
            </span>
          </div>
        </section>

        <aside
          className="wc-raster-spike__aside"
          aria-label={messages.rasterSpike.metrics.asideLabel}
          tabIndex={0}
        >
          <Panel
            title={messages.rasterSpike.metrics.title}
            description={messages.rasterSpike.metrics.lead}
            actions={
              controller.benchmarkStale ? (
                <Badge tone="warning">
                  {messages.rasterSpike.metrics.stale}
                </Badge>
              ) : null
            }
          >
            <div
              className="wc-raster-spike__verdict"
              data-testid="raster-spike-verdict"
              data-state={verdict}
            >
              <div className="wc-raster-spike__verdict-head">
                <span className="wc-raster-spike__verdict-label">
                  {messages.rasterSpike.metrics.verdictLabel}
                </span>
                <strong>{verdictLabel}</strong>
              </div>
              <p className="wc-raster-spike__verdict-reason">{verdictReason}</p>
              {controller.benchmarkStale ? (
                <span className="wc-raster-spike__stale">
                  {messages.rasterSpike.metrics.staleHint}
                </span>
              ) : null}
            </div>
            <div
              className="wc-raster-spike__metrics"
              aria-busy={busy ? true : undefined}
            >
              <table className="wc-raster-spike__metrics-table">
                <caption className="wc-visually-hidden">
                  {messages.rasterSpike.metrics.title}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {messages.rasterSpike.metrics.columns.metric}
                    </th>
                    <th scope="col">
                      {messages.rasterSpike.metrics.columns.value}
                    </th>
                    <th scope="col">
                      {messages.rasterSpike.metrics.columns.status}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {metricRows.map((row) => (
                    <tr
                      key={row.id}
                      data-testid={`raster-spike-metric-${row.id}`}
                      data-status={row.status}
                    >
                      <th scope="row">
                        <span>{messages.rasterSpike.metrics.rows[row.id]}</span>
                        <span className="wc-raster-spike__threshold">
                          {messages.rasterSpike.metrics.thresholds[row.id]}
                        </span>
                      </th>
                      <td>
                        <MetricValue
                          row={row}
                          messages={messages}
                          formats={formats}
                          reference={reference}
                        />
                      </td>
                      <td>{messages.rasterSpike.metrics.status[row.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="wc-raster-spike__note">
              {messages.rasterSpike.metrics.memoryNote}
            </p>
          </Panel>

          <Panel
            title={messages.rasterSpike.annotations.title}
            actions={
              <Badge tone="neutral">
                {formats.plural(
                  controller.annotations.length,
                  messages.rasterSpike.annotations.count,
                )}
              </Badge>
            }
          >
            {controller.annotations.length === 0 ? (
              <p className="wc-raster-spike__annotations-empty">
                {messages.rasterSpike.annotations.empty}
              </p>
            ) : (
              <ul className="wc-raster-spike__annotations-list">
                {controller.annotations.map(
                  (annotation: RasterLabelOperation) => (
                    <li key={annotation.id}>
                      <button
                        type="button"
                        className="wc-raster-spike__annotation-row"
                        data-testid="raster-spike-annotation"
                        data-annotation-id={annotation.id}
                        data-selected={
                          annotation.id === controller.selectedAnnotationId
                            ? 'true'
                            : 'false'
                        }
                        aria-current={
                          annotation.id === controller.selectedAnnotationId
                            ? 'true'
                            : undefined
                        }
                        aria-label={messages.rasterSpike.annotations.select(
                          annotation.text,
                        )}
                        onClick={() => {
                          controller.focusAnnotation(annotation.id);
                        }}
                      >
                        {annotation.text}
                      </button>
                    </li>
                  ),
                )}
              </ul>
            )}
          </Panel>
        </aside>
      </div>

      <details
        className="wc-raster-spike__report"
        onToggle={(event) => {
          setReportOpen(event.currentTarget.open);
        }}
      >
        <summary>{messages.rasterSpike.metrics.download}</summary>
        <pre
          data-testid="raster-spike-report"
          tabIndex={reportOpen ? 0 : undefined}
          aria-label={messages.rasterSpike.metrics.download}
        >
          {JSON.stringify(controller.benchmarkArtifact, null, 2)}
        </pre>
      </details>
    </div>
  );
}
