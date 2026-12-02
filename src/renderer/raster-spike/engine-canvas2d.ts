/**
 * Motor Canvas 2D del spike (#161).
 *
 * Seis capas offscreen a resolución de documento, composición a viewport con
 * cámara, preview en overlay, commit incremental y tres estrategias de
 * deshacer medibles. No crea archivos temporales: PNG y SVG se generan en
 * memoria.
 */
import {
  RASTER_LAYER_IDS,
  type RasterAvailability,
  type RasterBrushPreview,
  type RasterCamera,
  type RasterDocument,
  type RasterEngine,
  type RasterEngineKind,
  type RasterEngineMemory,
  type RasterEngineTimings,
  type RasterExportScale,
  type RasterLayerId,
  type RasterOperation,
  type RasterPngExport,
  type RasterPoint,
  type RasterSvgExport,
  type RasterUndoStrategy,
  type RasterViewport,
} from './contracts';
import { ATLAS_STAMP_SIZE, ATLAS_VARIANTS } from './atlas';
import {
  browserCanvasFactory,
  canvasToPngBytes,
  canvasToSvgDataUrl,
  createCanvasSurface,
  disposeCanvas,
  imageDataFromSnapshot,
  regionSnapshotFromImageData,
  type RasterCanvasFactory,
  type RasterCanvasSurface,
} from './canvas-host';
import {
  buildAtlasCanvases,
  drawLabelOperation,
  drawOperation,
  type RasterAtlasCanvases,
} from './draw-ops';
import { planPngExport, checkSvgBudget } from './export-plan';
import {
  dirtyRectForOperation,
  operationBounds,
  rectToPixels,
} from './geometry';
import { RASTER_BACKGROUND_COLOR } from './paint';
import {
  renderDocumentSvg,
  svgByteLength,
  type SvgLayerImage,
} from './serialize';
import { SpatialGrid } from './spatial-index';
import { UndoHistory, planUndoAction, type RegionSnapshot } from './undo-plan';

/** Opciones del motor Canvas 2D. */
export interface Canvas2dRasterEngineOptions {
  readonly target: HTMLCanvasElement;
  readonly canvasFactory?: RasterCanvasFactory;
  readonly undoStrategy?: RasterUndoStrategy;
  readonly snapshotBudgetBytes?: number;
  readonly maxExportPixels?: number;
  readonly now?: () => number;
  /**
   * La UI del laboratorio superpone etiquetas como DOM/SVG editable; por
   * defecto la capa de anotaciones no se compone en pantalla. Actívalo si el
   * consumidor prefiere que el motor dibuje también el texto.
   */
  readonly composeAnnotations?: boolean;
}

const DEFAULT_SNAPSHOT_BUDGET_BYTES = 64 * 1_024 * 1_024;
const SPATIAL_CELL_SIZE = 256;

function defaultNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function cloneTimingSamples(samples: readonly number[]): readonly number[] {
  return [...samples];
}

export class Canvas2dRasterEngine implements RasterEngine {
  readonly kind: RasterEngineKind = 'canvas2d';

  private readonly target: HTMLCanvasElement;
  private readonly factory: RasterCanvasFactory;
  private readonly strategy: RasterUndoStrategy;
  private readonly maxExportPixels: number;
  private readonly composeAnnotations: boolean;
  private readonly now: () => number;
  private readonly history: UndoHistory;

  private document: RasterDocument | null = null;
  private layers = new Map<RasterLayerId, RasterCanvasSurface>();
  private operations: RasterOperation[] = [];
  private index = new SpatialGrid<RasterOperation>(SPATIAL_CELL_SIZE);
  private atlas: RasterAtlasCanvases | null = null;
  private overlay: RasterCanvasSurface | null = null;
  private previewBrush: RasterBrushPreview | null = null;
  private previewPoint: RasterPoint | null = null;
  private lastCamera: RasterCamera | null = null;
  private lastViewport: RasterViewport | null = null;
  private ready = false;
  private failureReason: RasterAvailability['reason'] = null;
  private peakBytes = 0;

  private loadMs: number | null = null;
  private readonly previewSamples: number[] = [];
  private readonly commitSamples: number[] = [];
  private readonly undoSamples: number[] = [];
  private readonly redoSamples: number[] = [];
  private readonly exportPngSamples: number[] = [];
  private readonly exportSvgSamples: number[] = [];

  constructor(options: Canvas2dRasterEngineOptions) {
    this.target = options.target;
    this.factory = options.canvasFactory ?? browserCanvasFactory;
    this.strategy = options.undoStrategy ?? 'dirty-replay';
    this.maxExportPixels = options.maxExportPixels ?? 40_000_000;
    this.composeAnnotations = options.composeAnnotations ?? false;
    this.now = options.now ?? defaultNow;
    this.history = new UndoHistory(
      this.strategy,
      options.snapshotBudgetBytes ?? DEFAULT_SNAPSHOT_BUDGET_BYTES,
    );
  }

  availability(): RasterAvailability {
    return {
      status: this.failureReason === null ? 'available' : 'unsupported',
      renderer: 'canvas2d',
      reason: this.failureReason,
    };
  }

  load(document: RasterDocument): void {
    const started = this.now();
    this.resetDocument();
    this.clearSamples();
    this.document = document;
    this.index = new SpatialGrid<RasterOperation>(SPATIAL_CELL_SIZE);

    try {
      this.atlas = buildAtlasCanvases(this.factory);

      for (const layerId of RASTER_LAYER_IDS) {
        const surface = createCanvasSurface(
          this.factory,
          document.width,
          document.height,
          this.strategy === 'region-snapshot',
        );

        if (surface === null) {
          this.failureReason = 'exception';
          this.resetDocument();
          return;
        }

        this.layers.set(layerId, surface);
      }

      for (const operation of document.operations) {
        const surface = this.layers.get(operation.layerId);

        if (surface === undefined) {
          this.failureReason = 'exception';
          this.resetDocument();
          return;
        }

        drawOperation(surface.context, operation, this.atlas);
        this.operations.push(operation);
        this.index.insert(operation, operationBounds(operation));
      }

      this.history.clear();
      this.ready = true;
      this.failureReason = null;
      this.noteMemory();
    } catch {
      this.failureReason = 'exception';
      this.resetDocument();
    } finally {
      this.loadMs = this.now() - started;
    }
  }

  preview(brush: RasterBrushPreview, point: RasterPoint | null): void {
    const started = this.now();
    this.previewBrush = brush;
    this.previewPoint = point;

    if (this.lastCamera !== null && this.lastViewport !== null) {
      this.compose(this.lastCamera, this.lastViewport);
    } else {
      this.renderOverlay();
    }

    this.previewSamples.push(this.now() - started);
  }

  commit(operation: RasterOperation): void {
    if (!this.ready || this.document === null || this.atlas === null) {
      return;
    }

    const started = this.now();
    const dirty = rectToPixels(
      dirtyRectForOperation(operation),
      this.document.width,
      this.document.height,
    );

    if (dirty === null) {
      return;
    }

    let snapshot: RegionSnapshot | null = null;

    if (
      this.strategy === 'region-snapshot' &&
      operation.kind !== 'label' &&
      this.history.canStoreSnapshot(dirty)
    ) {
      const surface = this.layers.get(operation.layerId);

      if (surface !== undefined) {
        const image = surface.context.getImageData(
          dirty.x,
          dirty.y,
          dirty.width,
          dirty.height,
        );
        snapshot = regionSnapshotFromImageData(image, dirty);
      }
    }

    this.history.record(operation, dirty, snapshot);
    this.operations.push(operation);
    this.index.insert(operation, operationBounds(operation));

    const surface = this.layers.get(operation.layerId);

    if (surface !== undefined) {
      drawOperation(surface.context, operation, this.atlas);
    }

    this.commitSamples.push(this.now() - started);
    this.noteMemory();
  }

  undo(): boolean {
    const record = this.history.undo();

    if (record === null) {
      return false;
    }

    const started = this.now();
    this.removeOperation(record.operation);
    const action = planUndoAction(record, this.strategy);

    if (action.kind === 'restore-snapshot') {
      const surface = this.layers.get(record.operation.layerId);

      if (surface !== undefined) {
        surface.context.putImageData(
          imageDataFromSnapshot(surface.context, action.snapshot),
          action.snapshot.rect.x,
          action.snapshot.rect.y,
        );
      }
    } else if (action.kind === 'replay-layer') {
      this.redrawLayer(action.layerId);
    } else if (record.operation.layerId === 'annotations') {
      // El texto tiene métricas de fuente difíciles de acotar con exactitud;
      // se repinta la capa completa en lugar de arriesgar restos fuera del bbox.
      this.redrawLayer('annotations');
    } else {
      this.redrawRegion(record.operation.layerId, action.rect);
    }

    this.undoSamples.push(this.now() - started);
    this.noteMemory();
    return true;
  }

  redo(): boolean {
    const record = this.history.redo();

    if (record === null || this.atlas === null) {
      return false;
    }

    const started = this.now();
    this.operations.push(record.operation);
    this.index.insert(record.operation, operationBounds(record.operation));

    const surface = this.layers.get(record.operation.layerId);

    if (surface !== undefined) {
      drawOperation(surface.context, record.operation, this.atlas);
    }

    this.redoSamples.push(this.now() - started);
    this.noteMemory();
    return true;
  }

  compose(camera: RasterCamera, viewport: RasterViewport): void {
    if (!this.ready || this.document === null) {
      return;
    }

    if (
      this.target.width !== Math.max(1, Math.round(viewport.width)) ||
      this.target.height !== Math.max(1, Math.round(viewport.height))
    ) {
      this.target.width = Math.max(1, Math.round(viewport.width));
      this.target.height = Math.max(1, Math.round(viewport.height));
    }

    const context = this.target.getContext('2d');

    if (context === null) {
      return;
    }

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.target.width, this.target.height);
    context.fillStyle = RASTER_BACKGROUND_COLOR;
    context.fillRect(0, 0, this.target.width, this.target.height);

    context.setTransform(
      camera.zoom,
      0,
      0,
      camera.zoom,
      -camera.x * camera.zoom,
      -camera.y * camera.zoom,
    );

    for (const layer of this.document.layers) {
      if (!layer.visible) {
        continue;
      }

      if (layer.id === 'annotations' && !this.composeAnnotations) {
        // La UI superpone las etiquetas como DOM/SVG editable; se rasterizan
        // solo al exportar. La capa sigue existiendo para PNG.
        continue;
      }

      const surface = this.layers.get(layer.id);

      if (surface === undefined) {
        continue;
      }

      context.globalAlpha = layer.opacity;
      context.drawImage(surface.canvas, 0, 0);
    }

    context.globalAlpha = 1;
    context.setTransform(1, 0, 0, 1, 0, 0);

    this.lastCamera = camera;
    this.lastViewport = viewport;
    this.renderOverlay();

    if (this.overlay !== null) {
      context.drawImage(this.overlay.canvas, 0, 0);
    }
  }

  async exportPng(scale: RasterExportScale): Promise<RasterPngExport> {
    if (!this.ready || this.document === null) {
      return {
        ok: false,
        reason: this.failureReason === null ? 'invalid-state' : 'unsupported',
      };
    }

    const started = this.now();
    const plan = planPngExport({
      width: this.document.width,
      height: this.document.height,
      scale,
      maxPixels: this.maxExportPixels,
    });

    if (!plan.allowed) {
      return {
        ok: false,
        reason:
          plan.reason === 'pixel-budget'
            ? 'pixel-budget'
            : plan.reason === 'unsupported-scale'
              ? 'unsupported'
              : 'invalid-state',
      };
    }

    const surface = createCanvasSurface(this.factory, plan.width, plan.height);

    if (surface === null) {
      return { ok: false, reason: 'encoding-failed' };
    }

    const context = surface.context;
    context.fillStyle = RASTER_BACKGROUND_COLOR;
    context.fillRect(0, 0, plan.width, plan.height);
    context.setTransform(plan.scale, 0, 0, plan.scale, 0, 0);

    for (const layer of this.document.layers) {
      if (!layer.visible || layer.id === 'annotations') {
        continue;
      }

      const layerSurface = this.layers.get(layer.id);

      if (layerSurface === undefined) {
        continue;
      }

      context.globalAlpha = layer.opacity;
      context.drawImage(layerSurface.canvas, 0, 0);
    }

    const annotationsLayer = this.document.layers.find(
      (layer) => layer.id === 'annotations',
    );

    if (annotationsLayer?.visible === true) {
      context.globalAlpha = annotationsLayer.opacity;

      for (const operation of this.operations) {
        if (operation.kind === 'label') {
          drawLabelOperation(context, operation);
        }
      }
    }

    context.globalAlpha = 1;
    const bytes = await canvasToPngBytes(surface.canvas);
    disposeCanvas(surface.canvas);

    if (bytes === null) {
      return { ok: false, reason: 'encoding-failed' };
    }

    this.exportPngSamples.push(this.now() - started);
    return {
      ok: true,
      bytes,
      mime: 'image/png',
      width: plan.width,
      height: plan.height,
      scale,
    };
  }

  async exportSvg(): Promise<RasterSvgExport> {
    if (!this.ready || this.document === null) {
      return {
        ok: false,
        reason: this.failureReason === null ? 'invalid-state' : 'unsupported',
        attemptedBytes: 0,
      };
    }

    const started = this.now();
    const images: SvgLayerImage[] = [];
    let attemptedBytes = 0;

    try {
      for (const layer of this.document.layers) {
        if (!layer.visible || layer.id === 'annotations') {
          continue;
        }

        const layerSurface = this.layers.get(layer.id);

        if (layerSurface === undefined) {
          continue;
        }

        const surface = createCanvasSurface(
          this.factory,
          this.document.width,
          this.document.height,
        );

        if (surface === null) {
          return {
            ok: false,
            reason: 'encoding-failed',
            attemptedBytes,
          };
        }

        surface.context.drawImage(layerSurface.canvas, 0, 0);
        images.push({
          layerId: layer.id,
          dataUrl: canvasToSvgDataUrl(surface.canvas),
        });
        disposeCanvas(surface.canvas);
      }

      const currentDocument: RasterDocument = {
        ...this.document,
        operations: this.operations,
      };
      const svg = renderDocumentSvg(
        currentDocument,
        images,
        RASTER_BACKGROUND_COLOR,
      );
      const bytes = svgByteLength(svg);
      attemptedBytes = bytes;
      const budget = checkSvgBudget(bytes);

      if (!budget.allowed) {
        return { ok: false, reason: 'byte-budget', attemptedBytes: bytes };
      }

      this.exportSvgSamples.push(this.now() - started);
      return { ok: true, svg, bytes };
    } catch {
      return {
        ok: false,
        reason: 'encoding-failed',
        attemptedBytes,
      };
    }
  }

  timings(): RasterEngineTimings {
    return {
      loadMs: this.loadMs,
      previewMs: cloneTimingSamples(this.previewSamples),
      commitMs: cloneTimingSamples(this.commitSamples),
      undoMs: cloneTimingSamples(this.undoSamples),
      redoMs: cloneTimingSamples(this.redoSamples),
      exportPngMs: cloneTimingSamples(this.exportPngSamples),
      exportSvgMs: cloneTimingSamples(this.exportSvgSamples),
      undoStrategy: this.strategy,
    };
  }

  memory(): RasterEngineMemory {
    const layerBytes =
      this.document === null
        ? 0
        : this.document.width *
          this.document.height *
          4 *
          RASTER_LAYER_IDS.length;
    const atlasBytes =
      ATLAS_STAMP_SIZE * ATLAS_VARIANTS * ATLAS_STAMP_SIZE * 4 * 2;
    const historyBytes = this.history.snapshotBytes;
    const totalBytes = this.ready ? layerBytes + atlasBytes + historyBytes : 0;

    return {
      layerBytes: this.ready ? layerBytes : 0,
      atlasBytes: this.ready ? atlasBytes : 0,
      historyBytes,
      totalBytes,
      peakBytes: Math.max(this.peakBytes, totalBytes),
    };
  }

  dispose(): void {
    this.resetDocument();
    this.document = null;
    this.ready = false;
    this.loadMs = null;
  }

  private resetDocument(): void {
    for (const surface of this.layers.values()) {
      disposeCanvas(surface.canvas);
    }
    this.layers.clear();

    if (this.overlay !== null) {
      disposeCanvas(this.overlay.canvas);
      this.overlay = null;
    }

    if (this.atlas !== null) {
      disposeCanvas(this.atlas.forest);
      disposeCanvas(this.atlas.mountain);
      this.atlas = null;
    }

    this.operations = [];
    this.index = new SpatialGrid<RasterOperation>(SPATIAL_CELL_SIZE);
    this.history.clear();
    this.previewBrush = null;
    this.previewPoint = null;
    this.lastCamera = null;
    this.lastViewport = null;
    this.ready = false;
    this.peakBytes = 0;
  }

  private renderOverlay(): void {
    const viewport = this.lastViewport;

    if (viewport === null) {
      return;
    }

    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));

    if (
      this.overlay === null ||
      this.overlay.canvas.width !== width ||
      this.overlay.canvas.height !== height
    ) {
      if (this.overlay !== null) {
        disposeCanvas(this.overlay.canvas);
        this.overlay = null;
      }

      const surface = createCanvasSurface(this.factory, width, height);

      if (surface === null) {
        return;
      }

      this.overlay = surface;
    }

    const context = this.overlay.context;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);

    const brush = this.previewBrush;
    const point = this.previewPoint;
    const camera = this.lastCamera;

    if (brush === null || point === null || camera === null) {
      return;
    }

    const zoom = camera.zoom;
    const screenPoint = {
      x: (point.x - camera.x) * zoom,
      y: (point.y - camera.y) * zoom,
    };
    const radius = Math.max(1, (brush.size * zoom) / 2);
    context.save();
    context.fillStyle = brush.biomeColor;
    context.globalAlpha = Math.min(1, Math.max(0, brush.opacity * 0.45));
    context.beginPath();
    context.arc(screenPoint.x, screenPoint.y, radius, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = Math.min(1, Math.max(0, brush.opacity * 0.8));
    context.strokeStyle = brush.biomeColor;
    context.lineWidth = Math.max(1, zoom * 1.5);
    context.beginPath();
    context.arc(
      screenPoint.x,
      screenPoint.y,
      radius * (1 + brush.roughness * 0.08),
      0,
      Math.PI * 2,
    );
    context.stroke();
    context.restore();
  }

  private removeOperation(operation: RasterOperation): void {
    for (let index = this.operations.length - 1; index >= 0; index -= 1) {
      const candidate = this.operations[index];

      if (candidate?.id === operation.id) {
        this.operations.splice(index, 1);
        break;
      }
    }

    this.index.remove(operation);
  }

  private redrawLayer(layerId: RasterLayerId): void {
    const surface = this.layers.get(layerId);

    if (
      surface === undefined ||
      this.document === null ||
      this.atlas === null
    ) {
      return;
    }

    surface.context.clearRect(0, 0, this.document.width, this.document.height);

    for (const operation of this.operations) {
      if (operation.layerId === layerId) {
        drawOperation(surface.context, operation, this.atlas);
      }
    }
  }

  private redrawRegion(
    layerId: RasterLayerId,
    rect: RegionSnapshot['rect'],
  ): void {
    const surface = this.layers.get(layerId);

    if (
      surface === undefined ||
      this.document === null ||
      this.atlas === null
    ) {
      return;
    }

    const pixelRect = rectToPixels(
      rect,
      this.document.width,
      this.document.height,
    );

    if (pixelRect === null) {
      return;
    }

    const context = surface.context;
    context.save();
    context.beginPath();
    context.rect(pixelRect.x, pixelRect.y, pixelRect.width, pixelRect.height);
    context.clip();
    context.clearRect(
      pixelRect.x,
      pixelRect.y,
      pixelRect.width,
      pixelRect.height,
    );

    for (const entry of this.index.query(pixelRect)) {
      if (entry.value.layerId === layerId) {
        drawOperation(context, entry.value, this.atlas);
      }
    }

    context.restore();
  }

  private noteMemory(): void {
    const total = this.memory().totalBytes;
    this.peakBytes = Math.max(this.peakBytes, total);
  }

  private clearSamples(): void {
    this.previewSamples.length = 0;
    this.commitSamples.length = 0;
    this.undoSamples.length = 0;
    this.redoSamples.length = 0;
    this.exportPngSamples.length = 0;
    this.exportSvgSamples.length = 0;
  }
}
