/**
 * Pintado Canvas 2D de las operaciones del spike.
 *
 * Se usa en carga, commit, repintado de capa y repintado de región, para que
 * las tres estrategias de deshacer produzcan exactamente los mismos píxeles.
 */
import { ATLAS_STAMP_SIZE, ATLAS_VARIANTS, createAtlasSheet } from './atlas';
import { atlasCanvasFromSheet, type RasterCanvasFactory } from './canvas-host';
import type { RasterLabelOperation, RasterOperation } from './contracts';
import {
  RASTER_LABEL_FONT_FAMILY,
  brushDabs,
  clampAtlasVariant,
  labelHaloWidth,
} from './paint';

/** Atlas ya volcados a canvas para `drawImage`. */
export interface RasterAtlasCanvases {
  readonly forest: HTMLCanvasElement;
  readonly mountain: HTMLCanvasElement;
  readonly variantSize: number;
  readonly variants: number;
}

/** Construye los dos atlas procedurales como canvas 2D. */
export function buildAtlasCanvases(
  factory: RasterCanvasFactory,
): RasterAtlasCanvases {
  return {
    forest: atlasCanvasFromSheet(createAtlasSheet('forest'), factory),
    mountain: atlasCanvasFromSheet(createAtlasSheet('mountain'), factory),
    variantSize: ATLAS_STAMP_SIZE,
    variants: ATLAS_VARIANTS,
  };
}

function drawBrush(
  context: CanvasRenderingContext2D,
  operation: Extract<RasterOperation, { kind: 'brush' }>,
): void {
  const dabs = brushDabs(operation);

  if (dabs.length === 0) {
    return;
  }

  context.save();
  context.globalAlpha = operation.opacity;
  context.fillStyle = operation.biomeColor;
  context.beginPath();

  for (const dab of dabs) {
    context.moveTo(dab.x + dab.radius, dab.y);
    context.arc(dab.x, dab.y, dab.radius, 0, Math.PI * 2);
  }

  context.fill();
  context.restore();
}

function drawStamp(
  context: CanvasRenderingContext2D,
  operation: Extract<RasterOperation, { kind: 'stamp' }>,
  atlas: RasterAtlasCanvases,
): void {
  const image = operation.stamp === 'forest' ? atlas.forest : atlas.mountain;
  const variant = clampAtlasVariant(operation.variant, atlas.variants);
  const sourceSize = atlas.variantSize;

  context.save();
  context.translate(operation.x, operation.y);
  context.rotate(operation.rotation);
  context.drawImage(
    image,
    variant * sourceSize,
    0,
    sourceSize,
    sourceSize,
    -operation.size / 2,
    -operation.size / 2,
    operation.size,
    operation.size,
  );
  context.restore();
}

function drawPath(
  context: CanvasRenderingContext2D,
  operation: Extract<RasterOperation, { kind: 'path' }>,
): void {
  const first = operation.points[0];

  if (first === undefined) {
    return;
  }

  context.save();
  context.strokeStyle = operation.color;
  context.lineWidth = operation.width;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(first.x, first.y);

  for (let index = 1; index < operation.points.length; index += 1) {
    const point = operation.points[index];

    if (point !== undefined) {
      context.lineTo(point.x, point.y);
    }
  }

  context.stroke();
  context.restore();
}

/** Pinta una etiqueta o icono con halo opcional. */
export function drawLabelOperation(
  context: CanvasRenderingContext2D,
  operation: RasterLabelOperation,
): void {
  context.save();
  context.font = `${operation.size}px ${RASTER_LABEL_FONT_FAMILY}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  if (operation.halo !== '') {
    context.strokeStyle = operation.halo;
    context.lineWidth = labelHaloWidth(operation.size);
    context.lineJoin = 'round';
    context.strokeText(operation.text, operation.x, operation.y);
  }

  context.fillStyle = operation.color;
  context.fillText(operation.text, operation.x, operation.y);
  context.restore();
}

/** Pinta una operación en el contexto de su capa. */
export function drawOperation(
  context: CanvasRenderingContext2D,
  operation: RasterOperation,
  atlas: RasterAtlasCanvases,
): void {
  switch (operation.kind) {
    case 'brush':
      drawBrush(context, operation);
      break;
    case 'stamp':
      drawStamp(context, operation, atlas);
      break;
    case 'path':
      drawPath(context, operation);
      break;
    case 'label':
      drawLabelOperation(context, operation);
      break;
  }
}
