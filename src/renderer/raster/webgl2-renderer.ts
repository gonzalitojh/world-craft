/**
 * Renderer WebGL2 mínimo del editor raster v4 (#190).
 *
 * Solo pinta el papel del documento sobre un canvas transparente: el exterior
 * lo resuelve la superficie CSS con `--surface-sunken`. El motor queda aislado
 * detrás de una interfaz pequeña para que el hook pueda sustituirlo en pruebas
 * y para que un fallo de contexto no se propague a React.
 *
 * Alcance 172A: fondo del documento y borde/rejilla como capas DOM. No hay
 * capas ni operaciones todavía.
 */

/** Estado de disponibilidad publicado por la sonda. */
export type Webgl2Availability = 'ready' | 'unsupported' | 'lost';

/** Rectángulo del papel en píxeles CSS. */
export interface WebglPaperRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Escena que dibuja el renderer en cada fotograma. */
export interface WebglScene {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly paper: WebglPaperRect;
  /** Color opaco `#rrggbb` del papel. */
  readonly background: string;
}

/** Renderer mínimo del papel; `null` si no hay WebGL2. */
export interface RasterWebglRenderer {
  /** Ajusta el búfer al tamaño CSS y al DPR efectivo (máximo 2). */
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  draw(scene: WebglScene): void;
  dispose(): void;
}

/** Lado máximo del búfer en píxeles de dispositivo. */
export const RASTER_MAX_DPR = 2;

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
uniform mat4 u_projection;
uniform vec4 u_rect;
void main() {
  vec2 pixel = u_rect.xy + a_position * u_rect.zw;
  gl_Position = u_projection * vec4(pixel, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec3 u_color;
out vec4 outColor;
void main() {
  outColor = vec4(u_color, 1.0);
}
`;

/**
 * Matriz ortográfica que lleva píxeles CSS (origen arriba a la izquierda) a
 * coordenadas de recorte.
 */
export function orthographicMatrix(
  width: number,
  height: number,
): Float32Array {
  const safeWidth = width > 0 ? width : 1;
  const safeHeight = height > 0 ? height : 1;

  return new Float32Array([
    2 / safeWidth,
    0,
    0,
    0,
    0,
    -2 / safeHeight,
    0,
    0,
    0,
    0,
    1,
    0,
    -1,
    1,
    0,
    1,
  ]);
}

/** Convierte `#rrggbb` a componentes normalizados; negro si no es válido. */
export function parseHexColor(color: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(color);

  if (match === null) {
    return [0, 0, 0];
  }

  const value = Number.parseInt(match[1] ?? '000000', 16);

  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/**
 * Comprueba WebGL2 sin lanzar.
 *
 * Crea un canvas desechable para no ensuciar el canvas real ni impedir que el
 * renderer obtenga su propio contexto después.
 */
export function probeWebgl2(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');

    if (context === null) {
      return false;
    }

    const lose = context.getExtension('WEBGL_lose_context');
    lose?.loseContext();

    return true;
  } catch {
    return false;
  }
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

  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

function linkProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);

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
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    gl.deleteProgram(program);
    return null;
  }

  return program;
}

/**
 * Crea el renderer sobre un canvas existente.
 *
 * Devuelve `null` si WebGL2 no está disponible o el programa no compila. Nunca
 * lanza: el hook lo traduce al estado `unsupported`.
 */
export function createRasterWebglRenderer(
  canvas: HTMLCanvasElement,
): RasterWebglRenderer | null {
  let gl: WebGL2RenderingContext | null;

  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
  } catch {
    return null;
  }

  if (gl === null) {
    return null;
  }

  const context = gl;
  const program = linkProgram(context);

  if (program === null) {
    return null;
  }

  const positionLocation = context.getAttribLocation(program, 'a_position');
  const projectionLocation = context.getUniformLocation(
    program,
    'u_projection',
  );
  const rectLocation = context.getUniformLocation(program, 'u_rect');
  const colorLocation = context.getUniformLocation(program, 'u_color');

  const buffer = context.createBuffer();

  if (
    buffer === null ||
    positionLocation < 0 ||
    projectionLocation === null ||
    rectLocation === null ||
    colorLocation === null
  ) {
    context.deleteProgram(program);
    return null;
  }

  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  context.bufferData(
    context.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    context.STATIC_DRAW,
  );
  context.bindBuffer(context.ARRAY_BUFFER, null);

  let disposed = false;
  let deviceRatio = 1;

  return {
    resize(cssWidth, cssHeight, dpr) {
      if (disposed) {
        return;
      }

      const ratio = Math.min(RASTER_MAX_DPR, Math.max(1, dpr || 1));
      const width = Math.max(1, Math.round(cssWidth * ratio));
      const height = Math.max(1, Math.round(cssHeight * ratio));

      if (canvas.width !== width) {
        canvas.width = width;
      }
      if (canvas.height !== height) {
        canvas.height = height;
      }

      deviceRatio = ratio;
      context.viewport(0, 0, width, height);
    },
    draw(scene) {
      if (disposed) {
        return;
      }

      const width = Math.max(1, Math.round(scene.viewportWidth * deviceRatio));
      const height = Math.max(
        1,
        Math.round(scene.viewportHeight * deviceRatio),
      );

      context.viewport(0, 0, width, height);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      context.useProgram(program);
      context.bindBuffer(context.ARRAY_BUFFER, buffer);
      context.enableVertexAttribArray(positionLocation);
      context.vertexAttribPointer(
        positionLocation,
        2,
        context.FLOAT,
        false,
        0,
        0,
      );
      context.uniformMatrix4fv(
        projectionLocation,
        false,
        orthographicMatrix(scene.viewportWidth, scene.viewportHeight),
      );
      context.uniform4f(
        rectLocation,
        scene.paper.left,
        scene.paper.top,
        Math.max(0, scene.paper.width),
        Math.max(0, scene.paper.height),
      );
      const [red, green, blue] = parseHexColor(scene.background);
      context.uniform3f(colorLocation, red, green, blue);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
      context.disableVertexAttribArray(positionLocation);
      context.bindBuffer(context.ARRAY_BUFFER, null);
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;
      context.deleteBuffer(buffer);
      context.deleteProgram(program);
    },
  };
}
