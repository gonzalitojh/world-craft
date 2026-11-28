/**
 * Marca procedural de un mapa (#153).
 *
 * Reutiliza la primitiva `WorldMark` y la función pura `worldMarkVariant`; no
 * duplica el hash. El modificador `--wide` la adapta a una miniatura 16:9 sin
 * tocar el sello 1:1 de mundo.
 */
import { worldMarkVariant } from '../../lib/world-mark';
import { cx } from '../../lib/class-names';

export interface MapMarkProps {
  readonly mapId: string;
  readonly className?: string;
}

/** Sello de mapa determinista, decorativo y sin texto. */
export function MapMark({ mapId, className }: MapMarkProps) {
  const { motif, tone } = worldMarkVariant(mapId);

  return (
    <span
      className={cx('wc-world-mark', 'wc-world-mark--wide', className)}
      data-motif={motif}
      data-tone={tone}
      aria-hidden="true"
    />
  );
}
