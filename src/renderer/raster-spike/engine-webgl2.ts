/**
 * Motor WebGL2 nativo del spike (#161).
 *
 * Sin dependencias: shaders propios, seis capas offscreen con texturas/FBO,
 * composición por quads texturizados, instancing de dabs y sellos, caminos
 * triangulados y atlas procedural. Si WebGL2 no está disponible, el motor
 * reporta `unsupported` y todos los métodos son no-op seguros: la página no se
 * rompe.
 *
 * El deshacer usa `layer-replay` o `dirty-replay` (el snapshot de región es una
 * estrategia de Canvas 2D). La exportación PNG usa `readPixels` con inversión de
 * filas; SVG rasteriza cada capa y deja las etiquetas como `<text>`.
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
  type RasterUnavailableReason,
  type RasterViewport,
} from './contracts';
import { ATLAS_STAMP_SIZE, ATLAS_VARIANTS, createAtlasSheet } from './atlas';
import {
  browserCanvasFactory,
  canvasToPngBytes,
  createCanvasSurface,
  disposeCanvas,
  rgbaToSvgDataUrl,
  type RasterCanvasFactory,
  type RasterCanvasSurface,
} from './canvas-host';
import { drawLabelOperation } from './draw-ops';
import { checkSvgBudget, planPngExport } from './export-plan';
import {
  dirtyRectForOperation,
  operationBounds,
  rectToPixels,
} from './geometry';
import {
  RASTER_BACKGROUND_COLOR,
  brushDabs,
  clampAtlasVariant,
  hexToRgb,
  type RasterRgb,
} from './paint';
import { flipRgbaRows, unpremultiplyRgba } from './pixels';
import {
  renderDocumentSvg,
  svgByteLength,
  type SvgLayerImage,
} from './serialize';
import { SpatialGrid } from './spatial-index';
import { UNIT_QUAD_POSITIONS, triangulatePath } from './triangulate';
import { UndoHistory, planUndoAction, type RegionSnapshot } from './undo-plan';

/** Opciones del motor WebGL2. */
export interface Webgl2RasterEngineOptions {
  readonly target: HTMLCanvasElement;
  readonly canvasFactory?: RasterCanvasFactory;
  readonly undoStrategy?: RasterUndoStrategy;
  readonly maxExportPixels?: number;
  readonly now?: () => number;
  /** Ver `Canvas2dRasterEngineOptions.composeAnnotations`. */
  readonly composeAnnotations?: boolean;
}

/* -------------------------------------------------------------------------- */
/* Shaders                                                                    */
/* -------------------------------------------------------------------------- */

const COMPOSITE_VERTEX = `#version 300 es
in vec2 a_position;
uniform vec2 u_documentSize;
uniform vec3 u_camera;
uniform vec2 u_viewport;
out vec2 v_uv;
void main() {
  vec2 unit = a_position + 0.5;
  vec2 doc = unit * u_documentSize;
  vec2 screen = (doc - u_camera.xy) * u_camera.z;
  vec2 clip = vec2(
    screen.x / u_viewport.x * 2.0 - 1.0,
    1.0 - screen.y / u_viewport.y * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
  v_uv = vec2(unit.x, 1.0 - unit.y);
}`;

const COMPOSITE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_texture;
uniform float u_opacity;
out vec4 outColor;
void main() {
  vec4 layer = texture(u_texture, v_uv);
  outColor = vec4(layer.rgb * u_opacity, layer.a * u_opacity);
}`;

const SPLAT_VERTEX = `#version 300 es
in vec2 a_position;
in vec4 a_instance;
uniform vec2 u_documentSize;
uniform vec3 u_camera;
uniform vec2 u_viewport;
out vec2 v_local;
out float v_seed;
void main() {
  vec2 doc = a_instance.xy + a_position * (a_instance.z * 2.0);
  vec2 screen = (doc - u_camera.xy) * u_camera.z;
  vec2 clip = vec2(
    screen.x / u_viewport.x * 2.0 - 1.0,
    1.0 - screen.y / u_viewport.y * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
  v_local = a_position * 2.0;
  v_seed = a_instance.w;
}`;

const SPLAT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_seed;
uniform vec3 u_color;
uniform float u_opacity;
uniform float u_roughness;
out vec4 outColor;
float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  float distanceFromCenter = length(v_local);
  float edge = 1.0 - smoothstep(0.86, 1.0, distanceFromCenter);
  float grain = 1.0 - u_roughness * 0.35 * hash(
    floor(v_local * 6.0) + vec2(v_seed, v_seed)
  );
  float alpha = edge * u_opacity * grain;
  if (alpha <= 0.003) {
    discard;
  }
  outColor = vec4(u_color, alpha);
}`;

const STAMP_VERTEX = `#version 300 es
in vec2 a_position;
in vec4 a_instance;
in float a_variant;
uniform vec2 u_documentSize;
uniform vec3 u_camera;
uniform vec2 u_viewport;
uniform float u_variants;
out vec2 v_uv;
void main() {
  float c = cos(a_instance.w);
  float s = sin(a_instance.w);
  vec2 rotated = vec2(
    a_position.x * c - a_position.y * s,
    a_position.x * s + a_position.y * c
  );
  vec2 doc = a_instance.xy + rotated * a_instance.z;
  vec2 screen = (doc - u_camera.xy) * u_camera.z;
  vec2 clip = vec2(
    screen.x / u_viewport.x * 2.0 - 1.0,
    1.0 - screen.y / u_viewport.y * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
  v_uv = vec2((a_variant + (a_position.x + 0.5)) / u_variants, a_position.y + 0.5);
}`;

const STAMP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_atlas;
out vec4 outColor;
void main() {
  vec4 stamp = texture(u_atlas, v_uv);
  if (stamp.a <= 0.002) {
    discard;
  }
  outColor = stamp;
}`;

const PATH_VERTEX = `#version 300 es
in vec2 a_position;
uniform vec2 u_documentSize;
uniform vec3 u_camera;
uniform vec2 u_viewport;
void main() {
  vec2 screen = (a_position - u_camera.xy) * u_camera.z;
  vec2 clip = vec2(
    screen.x / u_viewport.x * 2.0 - 1.0,
    1.0 - screen.y / u_viewport.y * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const PATH_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 u_color;
uniform float u_opacity;
out vec4 outColor;
void main() {
  outColor = vec4(u_color, u_opacity);
}`;

/* -------------------------------------------------------------------------- */
/* Recursos GL                                                                */
/* -------------------------------------------------------------------------- */

interface CompositeProgram {
  readonly program: WebGLProgram;
  readonly documentSize: WebGLUniformLocation | null;
  readonly camera: WebGLUniformLocation | null;
  readonly viewport: WebGLUniformLocation | null;
  readonly texture: WebGLUniformLocation | null;
  readonly opacity: WebGLUniformLocation | null;
}

interface SplatProgram {
  readonly program: WebGLProgram;
  readonly documentSize: WebGLUniformLocation | null;
  readonly camera: WebGLUniformLocation | null;
  readonly viewport: WebGLUniformLocation | null;
  readonly color: WebGLUniformLocation | null;
  readonly opacity: WebGLUniformLocation | null;
  readonly roughness: WebGLUniformLocation | null;
}

interface StampProgram {
  readonly program: WebGLProgram;
  readonly documentSize: WebGLUniformLocation | null;
  readonly camera: WebGLUniformLocation | null;
  readonly viewport: WebGLUniformLocation | null;
  readonly atlas: WebGLUniformLocation | null;
  readonly variants: WebGLUniformLocation | null;
}

interface PathProgram {
  readonly program: WebGLProgram;
  readonly documentSize: WebGLUniformLocation | null;
  readonly camera: WebGLUniformLocation | null;
  readonly viewport: WebGLUniformLocation | null;
  readonly color: WebGLUniformLocation | null;
  readonly opacity: WebGLUniformLocation | null;
}

interface WebglResources {
  readonly composite: CompositeProgram;
  readonly splat: SplatProgram;
  readonly stamp: StampProgram;
  readonly path: PathProgram;
  readonly quadBuffer: WebGLBuffer;
  readonly instanceBuffer: WebGLBuffer;
  readonly pathPositionBuffer: WebGLBuffer;
  readonly pathIndexBuffer: WebGLBuffer;
  readonly vao: WebGLVertexArrayObject;
}

interface LayerTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}

interface AtlasTexture {
  readonly texture: WebGLTexture;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);

  if (shader === null) {
    return null;
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
  attributes: readonly (readonly [string, number])[],
): WebGLProgram | null {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);

  if (vertex === null || fragment === null) {
    if (vertex !== null) {
      gl.deleteShader(vertex);
    }
    if (fragment !== null) {
      gl.deleteShader(fragment);
    }
    return null;
  }

  const program = gl.createProgram();

  if (program === null) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);

  for (const [name, location] of attributes) {
    gl.bindAttribLocation(program, location, name);
  }

  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  for (const [name, location] of attributes) {
    if (gl.getAttribLocation(program, name) !== location) {
      gl.deleteProgram(program);
      return null;
    }
  }

  return program;
}

function uniform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
): WebGLUniformLocation | null {
  return gl.getUniformLocation(program, name);
}

function createCompositeProgram(
  gl: WebGL2RenderingContext,
): CompositeProgram | null {
  const program = createProgram(gl, COMPOSITE_VERTEX, COMPOSITE_FRAGMENT, [
    ['a_position', 0],
  ]);

  return program === null
    ? null
    : {
        program,
        documentSize: uniform(gl, program, 'u_documentSize'),
        camera: uniform(gl, program, 'u_camera'),
        viewport: uniform(gl, program, 'u_viewport'),
        texture: uniform(gl, program, 'u_texture'),
        opacity: uniform(gl, program, 'u_opacity'),
      };
}

function createSplatProgram(gl: WebGL2RenderingContext): SplatProgram | null {
  const program = createProgram(gl, SPLAT_VERTEX, SPLAT_FRAGMENT, [
    ['a_position', 0],
    ['a_instance', 1],
  ]);

  return program === null
    ? null
    : {
        program,
        documentSize: uniform(gl, program, 'u_documentSize'),
        camera: uniform(gl, program, 'u_camera'),
        viewport: uniform(gl, program, 'u_viewport'),
        color: uniform(gl, program, 'u_color'),
        opacity: uniform(gl, program, 'u_opacity'),
        roughness: uniform(gl, program, 'u_roughness'),
      };
}

function createStampProgram(gl: WebGL2RenderingContext): StampProgram | null {
  const program = createProgram(gl, STAMP_VERTEX, STAMP_FRAGMENT, [
    ['a_position', 0],
    ['a_instance', 1],
    ['a_variant', 2],
  ]);

  return program === null
    ? null
    : {
        program,
        documentSize: uniform(gl, program, 'u_documentSize'),
        camera: uniform(gl, program, 'u_camera'),
        viewport: uniform(gl, program, 'u_viewport'),
        atlas: uniform(gl, program, 'u_atlas'),
        variants: uniform(gl, program, 'u_variants'),
      };
}

function createPathProgram(gl: WebGL2RenderingContext): PathProgram | null {
  const program = createProgram(gl, PATH_VERTEX, PATH_FRAGMENT, [
    ['a_position', 0],
  ]);

  return program === null
    ? null
    : {
        program,
        documentSize: uniform(gl, program, 'u_documentSize'),
        camera: uniform(gl, program, 'u_camera'),
        viewport: uniform(gl, program, 'u_viewport'),
        color: uniform(gl, program, 'u_color'),
        opacity: uniform(gl, program, 'u_opacity'),
      };
}

function deletePrograms(
  gl: WebGL2RenderingContext,
  programs: readonly (WebGLProgram | null)[],
): void {
  for (const program of programs) {
    if (program !== null) {
      gl.deleteProgram(program);
    }
  }
}

function createResources(gl: WebGL2RenderingContext): WebglResources | null {
  const composite = createCompositeProgram(gl);
  const splat = createSplatProgram(gl);
  const stamp = createStampProgram(gl);
  const path = createPathProgram(gl);
  const quadBuffer = gl.createBuffer();
  const instanceBuffer = gl.createBuffer();
  const pathPositionBuffer = gl.createBuffer();
  const pathIndexBuffer = gl.createBuffer();
  const vao = gl.createVertexArray();

  if (
    composite === null ||
    splat === null ||
    stamp === null ||
    path === null ||
    quadBuffer === null ||
    instanceBuffer === null ||
    pathPositionBuffer === null ||
    pathIndexBuffer === null ||
    vao === null
  ) {
    deletePrograms(gl, [
      composite?.program ?? null,
      splat?.program ?? null,
      stamp?.program ?? null,
      path?.program ?? null,
    ]);
    gl.deleteBuffer(quadBuffer);
    gl.deleteBuffer(instanceBuffer);
    gl.deleteBuffer(pathPositionBuffer);
    gl.deleteBuffer(pathIndexBuffer);
    gl.deleteVertexArray(vao);
    return null;
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, UNIT_QUAD_POSITIONS, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  return {
    composite,
    splat,
    stamp,
    path,
    quadBuffer,
    instanceBuffer,
    pathPositionBuffer,
    pathIndexBuffer,
    vao,
  };
}

function createLayerTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): LayerTarget | null {
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();

  if (texture === null || framebuffer === null) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    width,
    height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );

  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    return null;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, framebuffer };
}

function deleteLayerTarget(
  gl: WebGL2RenderingContext,
  target: LayerTarget,
): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

function uploadAtlasTexture(
  gl: WebGL2RenderingContext,
  kind: 'forest' | 'mountain',
): AtlasTexture | null {
  const sheet = createAtlasSheet(kind);
  const texture = gl.createTexture();

  if (texture === null) {
    return null;
  }

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    sheet.width,
    sheet.height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    sheet.rgba,
  );

  return {
    texture,
    width: sheet.width,
    height: sheet.height,
    bytes: sheet.rgba.byteLength,
  };
}

function readRenderer(gl: WebGL2RenderingContext): string | null {
  try {
    const extension = gl.getExtension('WEBGL_debug_renderer_info') as {
      readonly UNMASKED_RENDERER_WEBGL: number;
    } | null;

    if (extension === null) {
      return null;
    }

    const renderer = gl.getParameter(extension.UNMASKED_RENDERER_WEBGL);
    return typeof renderer === 'string' ? renderer : String(renderer);
  } catch {
    return null;
  }
}

/** Sonda de disponibilidad; deja libre el contexto de prueba. */
export function probeWebgl2(
  canvasFactory: RasterCanvasFactory = browserCanvasFactory,
): RasterAvailability {
  try {
    const canvas = canvasFactory.create(1, 1);
    const gl = canvas.getContext('webgl2');

    if (gl === null) {
      return {
        status: 'unsupported',
        renderer: null,
        reason: 'webgl2-unavailable',
      };
    }

    const renderer = readRenderer(gl);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { status: 'available', renderer, reason: null };
  } catch {
    return { status: 'unsupported', renderer: null, reason: 'exception' };
  }
}

function defaultNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function cloneTimingSamples(samples: readonly number[]): readonly number[] {
  return [...samples];
}

const BACKGROUND = hexToRgb(RASTER_BACKGROUND_COLOR) ?? {
  r: 0.87,
  g: 0.84,
  b: 0.76,
};
const WHITE: RasterRgb = { r: 1, g: 1, b: 1 };
const IDENTITY_CAMERA: RasterCamera = { x: 0, y: 0, zoom: 1 };
const SPATIAL_CELL_SIZE = 256;

function layerViewport(document: RasterDocument): RasterViewport {
  return { width: document.width, height: document.height };
}

function pixelScissor(
  rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  documentHeight: number,
): {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
} {
  return {
    x: rect.x,
    y: documentHeight - (rect.y + rect.height),
    width: rect.width,
    height: rect.height,
  };
}

export class Webgl2RasterEngine implements RasterEngine {
  readonly kind: RasterEngineKind = 'webgl2';

  private readonly target: HTMLCanvasElement;
  private readonly factory: RasterCanvasFactory;
  private readonly strategy: RasterUndoStrategy;
  private readonly maxExportPixels: number;
  private readonly composeAnnotations: boolean;
  private readonly now: () => number;
  private readonly history: UndoHistory;

  private gl: WebGL2RenderingContext | null = null;
  private resources: WebglResources | null = null;
  private document: RasterDocument | null = null;
  private targets = new Map<RasterLayerId, LayerTarget>();
  private atlasTextures = new Map<'forest' | 'mountain', AtlasTexture>();
  private labelCanvas: RasterCanvasSurface | null = null;
  private operations: RasterOperation[] = [];
  private index = new SpatialGrid<RasterOperation>(SPATIAL_CELL_SIZE);
  private previewBrush: RasterBrushPreview | null = null;
  private previewPoint: RasterPoint | null = null;
  private lastCamera: RasterCamera | null = null;
  private lastViewport: RasterViewport | null = null;
  private renderer: string | null = null;
  private failureReason: RasterUnavailableReason | null = null;
  private ready = false;
  private peakBytes = 0;

  private loadMs: number | null = null;
  private readonly previewSamples: number[] = [];
  private readonly commitSamples: number[] = [];
  private readonly undoSamples: number[] = [];
  private readonly redoSamples: number[] = [];
  private readonly exportPngSamples: number[] = [];
  private readonly exportSvgSamples: number[] = [];

  constructor(options: Webgl2RasterEngineOptions) {
    this.target = options.target;
    this.factory = options.canvasFactory ?? browserCanvasFactory;
    this.strategy =
      options.undoStrategy === 'region-snapshot'
        ? 'dirty-replay'
        : (options.undoStrategy ?? 'dirty-replay');
    this.maxExportPixels = options.maxExportPixels ?? 40_000_000;
    this.composeAnnotations = options.composeAnnotations ?? false;
    this.now = options.now ?? defaultNow;
    this.history = new UndoHistory(this.strategy, 0);

    try {
      const gl = this.target.getContext('webgl2', {
        antialias: false,
        alpha: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
      });

      if (gl === null) {
        this.failureReason = 'webgl2-unavailable';
        return;
      }

      this.gl = gl;
      this.renderer = readRenderer(gl);
      const resources = createResources(gl);

      if (resources === null) {
        this.failureReason = 'shader-compile';
        return;
      }

      this.resources = resources;
    } catch {
      this.failureReason = 'exception';
    }
  }

  availability(): RasterAvailability {
    const available = this.failureReason === null && this.resources !== null;

    return {
      status: available ? 'available' : 'unsupported',
      renderer: this.renderer,
      reason: available ? null : (this.failureReason ?? 'exception'),
    };
  }

  load(document: RasterDocument): void {
    if (this.gl === null || this.resources === null) {
      return;
    }

    const started = this.now();
    this.resetDocument();
    this.clearSamples();
    this.document = document;

    try {
      const maxTexture = Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE));

      if (
        document.width > maxTexture ||
        document.height > maxTexture ||
        ATLAS_STAMP_SIZE * ATLAS_VARIANTS > maxTexture
      ) {
        this.failureReason = 'max-texture-size';
        this.resetDocument();
        return;
      }

      for (const layerId of RASTER_LAYER_IDS) {
        const target = createLayerTarget(
          this.gl,
          document.width,
          document.height,
        );

        if (target === null) {
          this.failureReason = 'framebuffer-incomplete';
          this.resetDocument();
          return;
        }

        this.targets.set(layerId, target);
      }

      this.labelCanvas = createCanvasSurface(
        this.factory,
        document.width,
        document.height,
      );

      if (this.labelCanvas === null) {
        this.failureReason = 'exception';
        this.resetDocument();
        return;
      }

      for (const kind of ['forest', 'mountain'] as const) {
        const atlas = uploadAtlasTexture(this.gl, kind);

        if (atlas === null) {
          this.failureReason = 'exception';
          this.resetDocument();
          return;
        }

        this.atlasTextures.set(kind, atlas);
      }

      for (const layerId of RASTER_LAYER_IDS) {
        const target = this.targets.get(layerId);

        if (target !== undefined) {
          this.clearLayer(target, null);
        }
      }

      for (const operation of document.operations) {
        this.operations.push(operation);
        this.index.insert(operation, operationBounds(operation));
        this.drawOperationToTarget(operation, null);
      }

      this.redrawLabels();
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
    }

    this.previewSamples.push(this.now() - started);
  }

  commit(operation: RasterOperation): void {
    if (!this.ready || this.document === null) {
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

    this.history.record(operation, dirty, null);
    this.operations.push(operation);
    this.index.insert(operation, operationBounds(operation));

    if (operation.kind === 'label') {
      this.redrawLabels();
    } else {
      this.drawOperationToTarget(operation, null);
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

    if (record.operation.kind === 'label') {
      this.redrawLabels();
    } else if (action.kind === 'replay-layer') {
      this.redrawLayer(action.layerId);
    } else if (action.kind === 'replay-region') {
      this.redrawRegion(record.operation.layerId, action.rect);
    } else {
      this.redrawLayer(record.operation.layerId);
    }

    this.undoSamples.push(this.now() - started);
    this.noteMemory();
    return true;
  }

  redo(): boolean {
    const record = this.history.redo();

    if (record === null) {
      return false;
    }

    const started = this.now();
    this.operations.push(record.operation);
    this.index.insert(record.operation, operationBounds(record.operation));

    if (record.operation.kind === 'label') {
      this.redrawLabels();
    } else {
      this.drawOperationToTarget(record.operation, null);
    }

    this.redoSamples.push(this.now() - started);
    this.noteMemory();
    return true;
  }

  compose(camera: RasterCamera, viewport: RasterViewport): void {
    if (!this.ready || this.document === null || this.gl === null) {
      return;
    }

    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));

    if (this.target.width !== width || this.target.height !== height) {
      this.target.width = width;
      this.target.height = height;
    }

    this.lastCamera = camera;
    this.lastViewport = { width, height };
    this.compositeLayers(
      camera,
      { width, height },
      null,
      this.composeAnnotations,
    );

    if (this.previewBrush !== null && this.previewPoint !== null) {
      this.drawPreview(this.previewBrush, this.previewPoint, camera, {
        width,
        height,
      });
    }
  }

  async exportPng(scale: RasterExportScale): Promise<RasterPngExport> {
    if (!this.ready || this.document === null || this.gl === null) {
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

    const maxTexture = Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE));

    if (plan.width > maxTexture || plan.height > maxTexture) {
      return { ok: false, reason: 'unsupported' };
    }

    const exportTarget = createLayerTarget(this.gl, plan.width, plan.height);

    if (exportTarget === null) {
      return { ok: false, reason: 'unsupported' };
    }

    this.noteMemory(plan.width * plan.height * 4 * 2);
    this.compositeLayers(
      { x: 0, y: 0, zoom: plan.scale },
      { width: plan.width, height: plan.height },
      exportTarget.framebuffer,
      false,
    );

    const pixels = new Uint8Array(plan.width * plan.height * 4);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, exportTarget.framebuffer);
    this.gl.readPixels(
      0,
      0,
      plan.width,
      plan.height,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      pixels,
    );
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    deleteLayerTarget(this.gl, exportTarget);

    const surface = createCanvasSurface(this.factory, plan.width, plan.height);

    if (surface === null) {
      return { ok: false, reason: 'encoding-failed' };
    }

    const image = surface.context.createImageData(plan.width, plan.height);
    image.data.set(flipRgbaRows(pixels, plan.width, plan.height));
    surface.context.putImageData(image, 0, 0);
    surface.context.setTransform(plan.scale, 0, 0, plan.scale, 0, 0);

    const annotationsLayer = this.document.layers.find(
      (layer) => layer.id === 'annotations',
    );

    if (annotationsLayer?.visible === true) {
      surface.context.globalAlpha = annotationsLayer.opacity;

      for (const operation of this.operations) {
        if (operation.kind === 'label') {
          drawLabelOperation(surface.context, operation);
        }
      }
    }

    surface.context.globalAlpha = 1;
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
    if (!this.ready || this.document === null || this.gl === null) {
      return {
        ok: false,
        reason: this.failureReason === null ? 'invalid-state' : 'unsupported',
        attemptedBytes: 0,
      };
    }

    const started = this.now();
    let attemptedBytes = 0;

    try {
      const images: SvgLayerImage[] = [];

      for (const layer of this.document.layers) {
        if (!layer.visible || layer.id === 'annotations') {
          continue;
        }

        const target = this.targets.get(layer.id);

        if (target === undefined) {
          continue;
        }

        const pixels = this.readTargetPixels(target);
        const dataUrl = rgbaToSvgDataUrl(
          this.factory,
          pixels,
          this.document.width,
          this.document.height,
        );

        if (dataUrl === null) {
          return {
            ok: false,
            reason: 'encoding-failed',
            attemptedBytes,
          };
        }

        images.push({ layerId: layer.id, dataUrl });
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
    if (!this.ready || this.document === null) {
      return {
        layerBytes: 0,
        atlasBytes: 0,
        historyBytes: 0,
        totalBytes: 0,
        peakBytes: this.peakBytes,
      };
    }

    const layerBytes =
      this.document.width * this.document.height * 4 * RASTER_LAYER_IDS.length;
    const atlasBytes = [...this.atlasTextures.values()].reduce(
      (total, atlas) => total + atlas.bytes,
      0,
    );
    const labelBytes =
      this.labelCanvas === null
        ? 0
        : this.document.width * this.document.height * 4;
    const totalBytes = layerBytes + atlasBytes + labelBytes;

    return {
      layerBytes,
      atlasBytes,
      historyBytes: 0,
      totalBytes,
      peakBytes: Math.max(this.peakBytes, totalBytes),
    };
  }

  dispose(): void {
    if (this.gl !== null) {
      this.resetDocument();

      if (this.resources !== null) {
        deletePrograms(this.gl, [
          this.resources.composite.program,
          this.resources.splat.program,
          this.resources.stamp.program,
          this.resources.path.program,
        ]);
        this.gl.deleteBuffer(this.resources.quadBuffer);
        this.gl.deleteBuffer(this.resources.instanceBuffer);
        this.gl.deleteBuffer(this.resources.pathPositionBuffer);
        this.gl.deleteBuffer(this.resources.pathIndexBuffer);
        this.gl.deleteVertexArray(this.resources.vao);
      }

      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    this.resources = null;
    this.gl = null;
    this.document = null;
    this.ready = false;
    this.loadMs = null;
  }

  /* ---------------------------------------------------------------------- */
  /* Interno                                                                */
  /* ---------------------------------------------------------------------- */

  private resetDocument(): void {
    if (this.gl !== null) {
      for (const target of this.targets.values()) {
        deleteLayerTarget(this.gl, target);
      }

      for (const atlas of this.atlasTextures.values()) {
        this.gl.deleteTexture(atlas.texture);
      }
    }

    this.targets.clear();
    this.atlasTextures.clear();

    if (this.labelCanvas !== null) {
      disposeCanvas(this.labelCanvas.canvas);
      this.labelCanvas = null;
    }

    this.operations = [];
    this.index = new SpatialGrid<RasterOperation>(SPATIAL_CELL_SIZE);
    this.history.clear();
    this.previewBrush = null;
    this.previewPoint = null;
    this.lastCamera = null;
    this.lastViewport = null;
    this.document = null;
    this.ready = false;
    this.peakBytes = 0;
  }

  private clearLayer(
    target: LayerTarget,
    scissor: RegionSnapshot['rect'] | null,
  ): void {
    const gl = this.gl;

    if (gl === null || this.document === null) {
      return;
    }

    this.prepareFramebuffer(
      gl,
      target.framebuffer,
      layerViewport(this.document),
      scissor,
      this.document.height,
    );
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private prepareFramebuffer(
    gl: WebGL2RenderingContext,
    framebuffer: WebGLFramebuffer | null,
    viewport: RasterViewport,
    scissor: RegionSnapshot['rect'] | null,
    documentHeight: number,
  ): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, viewport.width, viewport.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.colorMask(true, true, true, true);

    if (scissor === null) {
      gl.disable(gl.SCISSOR_TEST);
      return;
    }

    const scissorRect = pixelScissor(scissor, documentHeight);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      scissorRect.x,
      scissorRect.y,
      scissorRect.width,
      scissorRect.height,
    );
  }

  private compositeLayers(
    camera: RasterCamera,
    viewport: RasterViewport,
    framebuffer: WebGLFramebuffer | null,
    includeAnnotations: boolean,
  ): void {
    const gl = this.gl;
    const resources = this.resources;
    const document = this.document;

    if (gl === null || resources === null || document === null) {
      return;
    }

    this.prepareFramebuffer(gl, framebuffer, viewport, null, document.height);
    gl.clearColor(BACKGROUND.r, BACKGROUND.g, BACKGROUND.b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Las capas WebGL están premultiplicadas; las etiquetas se suben también
    // premultiplicadas. La composición usa ONE para no oscurecer los bordes.
    gl.blendFuncSeparate(
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    gl.useProgram(resources.composite.program);
    gl.bindVertexArray(resources.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.uniform2f(
      resources.composite.documentSize,
      document.width,
      document.height,
    );
    gl.uniform3f(resources.composite.camera, camera.x, camera.y, camera.zoom);
    gl.uniform2f(resources.composite.viewport, viewport.width, viewport.height);
    gl.uniform1i(resources.composite.texture, 0);
    gl.activeTexture(gl.TEXTURE0);

    for (const layer of document.layers) {
      if (!layer.visible) {
        continue;
      }

      if (!includeAnnotations && layer.id === 'annotations') {
        // En pantalla, la UI superpone las etiquetas como DOM/SVG editable.
        // Al exportar PNG sí se rasterizan desde la textura de anotaciones.
        continue;
      }

      const target = this.targets.get(layer.id);

      if (target === undefined) {
        continue;
      }

      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.uniform1f(resources.composite.opacity, layer.opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private drawPreview(
    brush: RasterBrushPreview,
    point: RasterPoint,
    camera: RasterCamera,
    viewport: RasterViewport,
  ): void {
    const document = this.document;

    if (document === null) {
      return;
    }

    const instances = new Float32Array([point.x, point.y, brush.size / 2, 0]);
    this.drawSplatInstances(
      instances,
      1,
      hexToRgb(brush.biomeColor) ?? WHITE,
      brush.opacity * 0.45,
      brush.roughness,
      camera,
      viewport,
      null,
      null,
    );
  }

  private drawOperationToTarget(
    operation: RasterOperation,
    scissor: RegionSnapshot['rect'] | null,
  ): void {
    const document = this.document;
    const target = this.targets.get(operation.layerId);

    if (document === null || target === undefined) {
      return;
    }

    const camera = IDENTITY_CAMERA;
    const viewport = layerViewport(document);

    switch (operation.kind) {
      case 'brush': {
        const dabs = brushDabs(operation);

        if (dabs.length === 0) {
          return;
        }

        const instances = new Float32Array(dabs.length * 4);

        for (let index = 0; index < dabs.length; index += 1) {
          const dab = dabs[index];

          if (dab === undefined) {
            continue;
          }

          const offset = index * 4;
          instances[offset] = dab.x;
          instances[offset + 1] = dab.y;
          instances[offset + 2] = dab.radius;
          instances[offset + 3] = (operation.seed % 100_000) + index * 0.37;
        }

        this.drawSplatInstances(
          instances,
          dabs.length,
          hexToRgb(operation.biomeColor) ?? WHITE,
          operation.opacity,
          operation.roughness,
          camera,
          viewport,
          target.framebuffer,
          scissor,
        );
        break;
      }
      case 'stamp': {
        const atlas = this.atlasTextures.get(operation.stamp);

        if (atlas === undefined) {
          return;
        }

        const instances = new Float32Array([
          operation.x,
          operation.y,
          operation.size,
          operation.rotation,
          clampAtlasVariant(operation.variant, ATLAS_VARIANTS),
        ]);
        this.drawStampInstances(
          instances,
          atlas,
          camera,
          viewport,
          target.framebuffer,
          scissor,
        );
        break;
      }
      case 'path': {
        const mesh = triangulatePath(operation.points, operation.width);

        if (mesh.indices.length === 0) {
          return;
        }

        this.drawPathMesh(
          mesh.positions,
          mesh.indices,
          hexToRgb(operation.color) ?? WHITE,
          1,
          camera,
          viewport,
          target.framebuffer,
          scissor,
        );
        break;
      }
      case 'label':
        break;
    }
  }

  private drawSplatInstances(
    instances: Float32Array,
    count: number,
    color: RasterRgb,
    opacity: number,
    roughness: number,
    camera: RasterCamera,
    viewport: RasterViewport,
    framebuffer: WebGLFramebuffer | null,
    scissor: RegionSnapshot['rect'] | null,
  ): void {
    const gl = this.gl;
    const resources = this.resources;
    const document = this.document;

    if (gl === null || resources === null || document === null || count <= 0) {
      return;
    }

    this.prepareFramebuffer(
      gl,
      framebuffer,
      viewport,
      scissor,
      document.height,
    );
    gl.useProgram(resources.splat.program);
    gl.bindVertexArray(resources.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, instances, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.uniform2f(resources.splat.documentSize, document.width, document.height);
    gl.uniform3f(resources.splat.camera, camera.x, camera.y, camera.zoom);
    gl.uniform2f(resources.splat.viewport, viewport.width, viewport.height);
    gl.uniform3f(resources.splat.color, color.r, color.g, color.b);
    gl.uniform1f(resources.splat.opacity, opacity);
    gl.uniform1f(resources.splat.roughness, roughness);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  private drawStampInstances(
    instances: Float32Array,
    atlas: AtlasTexture,
    camera: RasterCamera,
    viewport: RasterViewport,
    framebuffer: WebGLFramebuffer | null,
    scissor: RegionSnapshot['rect'] | null,
  ): void {
    const gl = this.gl;
    const resources = this.resources;
    const document = this.document;

    if (gl === null || resources === null || document === null) {
      return;
    }

    this.prepareFramebuffer(
      gl,
      framebuffer,
      viewport,
      scissor,
      document.height,
    );
    gl.useProgram(resources.stamp.program);
    gl.bindVertexArray(resources.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, instances, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    gl.uniform1i(resources.stamp.atlas, 0);
    gl.uniform1f(resources.stamp.variants, ATLAS_VARIANTS);
    gl.uniform2f(resources.stamp.documentSize, document.width, document.height);
    gl.uniform3f(resources.stamp.camera, camera.x, camera.y, camera.zoom);
    gl.uniform2f(resources.stamp.viewport, viewport.width, viewport.height);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
  }

  private drawPathMesh(
    positions: Float32Array,
    indices: Uint32Array,
    color: RasterRgb,
    opacity: number,
    camera: RasterCamera,
    viewport: RasterViewport,
    framebuffer: WebGLFramebuffer | null,
    scissor: RegionSnapshot['rect'] | null,
  ): void {
    const gl = this.gl;
    const resources = this.resources;
    const document = this.document;

    if (gl === null || resources === null || document === null) {
      return;
    }

    this.prepareFramebuffer(
      gl,
      framebuffer,
      viewport,
      scissor,
      document.height,
    );
    gl.useProgram(resources.path.program);
    gl.bindVertexArray(resources.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.pathPositionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.pathIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
    gl.uniform2f(resources.path.documentSize, document.width, document.height);
    gl.uniform3f(resources.path.camera, camera.x, camera.y, camera.zoom);
    gl.uniform2f(resources.path.viewport, viewport.width, viewport.height);
    gl.uniform3f(resources.path.color, color.r, color.g, color.b);
    gl.uniform1f(resources.path.opacity, opacity);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
  }

  private redrawLayer(layerId: RasterLayerId): void {
    const target = this.targets.get(layerId);

    if (target === undefined || this.document === null) {
      return;
    }

    if (layerId === 'annotations') {
      this.redrawLabels();
      return;
    }

    this.clearLayer(target, null);

    for (const operation of this.operations) {
      if (operation.layerId === layerId) {
        this.drawOperationToTarget(operation, null);
      }
    }
  }

  private redrawRegion(
    layerId: RasterLayerId,
    rect: RegionSnapshot['rect'],
  ): void {
    const target = this.targets.get(layerId);

    if (target === undefined || this.document === null || this.gl === null) {
      return;
    }

    if (layerId === 'annotations') {
      this.redrawLabels();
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

    this.clearLayer(target, pixelRect);

    for (const entry of this.index.query(pixelRect)) {
      if (entry.value.layerId === layerId) {
        this.drawOperationToTarget(entry.value, pixelRect);
      }
    }

    this.gl.disable(this.gl.SCISSOR_TEST);
  }

  private redrawLabels(): void {
    const gl = this.gl;
    const document = this.document;
    const canvas = this.labelCanvas;
    const target = this.targets.get('annotations');

    if (
      gl === null ||
      document === null ||
      canvas === null ||
      target === undefined
    ) {
      return;
    }

    canvas.context.setTransform(1, 0, 0, 1, 0, 0);
    canvas.context.clearRect(0, 0, document.width, document.height);

    for (const operation of this.operations) {
      if (operation.kind === 'label') {
        drawLabelOperation(canvas.context, operation);
      }
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      canvas.canvas,
    );
  }

  private readTargetPixels(target: LayerTarget): Uint8Array {
    const gl = this.gl;
    const document = this.document;

    if (gl === null || document === null) {
      return new Uint8Array(0);
    }

    const pixels = new Uint8Array(document.width * document.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.readPixels(
      0,
      0,
      document.width,
      document.height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return unpremultiplyRgba(
      flipRgbaRows(pixels, document.width, document.height),
      document.width,
      document.height,
    );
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

  private noteMemory(extraBytes = 0): void {
    this.peakBytes = Math.max(
      this.peakBytes,
      this.memory().totalBytes + extraBytes,
    );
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
