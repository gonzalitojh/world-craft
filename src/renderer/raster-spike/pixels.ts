/**
 * Volcado de píxeles entre GPU y canvas.
 *
 * `readPixels` de WebGL devuelve las filas de abajo arriba; `ImageData` y PNG
 * esperan arriba abajo. Esta función pura invierte las filas una sola vez.
 */

/** Invierte las filas RGBA de una imagen de `width × height`. */
export function flipRgbaRows(
  source: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return new Uint8Array(0);
  }

  const rowBytes = width * 4;

  if (source.byteLength < rowBytes * height) {
    return new Uint8Array(0);
  }

  const result = new Uint8Array(rowBytes * height);

  for (let row = 0; row < height; row += 1) {
    const destination = row * rowBytes;
    const origin = (height - 1 - row) * rowBytes;
    result.set(source.subarray(origin, origin + rowBytes), destination);
  }

  return result;
}

/**
 * Deshace la premultiplicación de un buffer RGBA.
 *
 * Las capas WebGL se pintan con blending estándar sobre un FBO transparente, así
 * que su RGB queda premultiplicado. `ImageData` y PNG esperan alfa recto; sin
 * esta corrección las capas del SVG tendrían halos oscuros.
 */
export function unpremultiplyRgba(
  source: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const length = width * height * 4;

  if (source.byteLength < length || length <= 0) {
    return new Uint8Array(0);
  }

  const result = new Uint8Array(length);

  for (let index = 0; index < length; index += 4) {
    const alpha = source[index + 3] ?? 0;
    result[index + 3] = alpha;

    if (alpha === 0) {
      continue;
    }

    result[index] = Math.min(
      255,
      Math.round(((source[index] ?? 0) * 255) / alpha),
    );
    result[index + 1] = Math.min(
      255,
      Math.round(((source[index + 1] ?? 0) * 255) / alpha),
    );
    result[index + 2] = Math.min(
      255,
      Math.round(((source[index + 2] ?? 0) * 255) / alpha),
    );
  }

  return result;
}
