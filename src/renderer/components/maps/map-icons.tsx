/**
 * Iconos del editor de mapas (#154).
 *
 * SVG inline de 20 px con `currentColor` y trazo 1,6. No introducen ninguna
 * librería: los decorativos ya van dentro de `aria-hidden` (lo aplica
 * `IconButton`) y el nombre accesible siempre lo pone el botón.
 */
import type { ReactNode } from 'react';

interface IconProps {
  readonly className?: string;
}

function Icon({ children, className }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function SelectToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.2 3.4 8.9 16l1.5-4.4L15 10z" />
    </Icon>
  );
}

export function PointToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="10" r="2.2" />
      <circle cx="10" cy="10" r="5.2" opacity="0.5" />
    </Icon>
  );
}

export function LineToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3.5 14.5 4-5 3 2.5 5.5-6.5" />
      <circle cx="3.5" cy="14.5" r="1.2" />
      <circle cx="16" cy="5.5" r="1.2" />
    </Icon>
  );
}

export function PolygonToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 3.4 16.2 7.6 13.8 15h-7.6L3.8 7.6z" />
    </Icon>
  );
}

export function RectangleToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="13" height="10" rx="1" />
    </Icon>
  );
}

export function CircleToolIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="10" r="6.2" />
      <path d="M10 3.8v2M10 14.2v2M3.8 10h2M14.2 10h2" opacity="0.6" />
    </Icon>
  );
}

export function MeasureIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3.2 12.2 9-9 4.6 4.6-9 9z" />
      <path d="m6.4 9 1.7 1.7M8.6 6.8l1.7 1.7M10.8 4.6l1.7 1.7M13 9.4l1.7 1.7" />
    </Icon>
  );
}

export function CartographyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="10" r="6.3" />
      <path d="m12.9 7.1-1.6 4.2-4.2 1.6 1.6-4.2z" />
      <path d="M10 3.7v1.1M10 15.2v1.1M3.7 10h1.1M15.2 10h1.1" opacity="0.6" />
    </Icon>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.2 5.2 3.8 8.6l3.4 3.4" />
      <path d="M4.2 8.6h6.2a4.4 4.4 0 0 1 0 8.8H8.2" />
    </Icon>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m12.8 5.2 3.4 3.4-3.4 3.4" />
      <path d="M15.8 8.6H9.6a4.4 4.4 0 0 0 0 8.8h2.2" />
    </Icon>
  );
}

export function SaveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 3.5h8.6l2.4 2.4v10.6h-11z" />
      <path d="M7 3.5v4h5v-4M7 16.5v-4.2h6v4.2" />
    </Icon>
  );
}

export function ExportIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 3.5v8.2M7 8.8l3 3 3-3" />
      <path d="M4 13.5v3h12v-3" />
    </Icon>
  );
}

export function ImportIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 11.7V3.5M7 6.4l3-3 3 3" />
      <path d="M4 13.5v3h12v-3" />
    </Icon>
  );
}

export function ZoomInIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.2 12.2 16 16M8.5 6.4v4.2M6.4 8.5h4.2" />
    </Icon>
  );
}

export function ZoomOutIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.2 12.2 16 16M6.4 8.5h4.2" />
    </Icon>
  );
}

export function FitIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />
      <path d="m3.8 3.8 3.2 3.2M16.2 3.8l-3.2 3.2M16.2 16.2l-3.2-3.2M3.8 16.2l3.2-3.2" />
    </Icon>
  );
}

export function FullscreenIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 7.5v-5h5M12.5 2.5h5v5M17.5 12.5v5h-5M7.5 17.5h-5v-5" />
    </Icon>
  );
}

export function ExitFullscreenIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.5 2.5v5h-5M12.5 2.5v5h5M17.5 12.5h-5v5M2.5 12.5h5v5" />
    </Icon>
  );
}

export function PanelsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4" width="13" height="12" rx="1.2" />
      <path d="M12.2 4v12" />
    </Icon>
  );
}

export function GridIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="14" height="14" rx="1" />
      <path d="M3 7.5h14M3 12.5h14M7.5 3v14M12.5 3v14" />
    </Icon>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.8 10s2.7-4.3 7.2-4.3S17.2 10 17.2 10s-2.7 4.3-7.2 4.3S2.8 10 2.8 10z" />
      <circle cx="10" cy="10" r="2.1" />
    </Icon>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.2 4.2 15.8 15.8" />
      <path d="M7.1 6.2C5 7.4 2.8 10 2.8 10s2.7 4.3 7.2 4.3c1 0 1.9-.2 2.8-.6" />
      <path d="M9.1 5.8c.3 0 .6-.1.9-.1 4.5 0 7.2 4.3 7.2 4.3s-.7 1.2-1.9 2.3" />
    </Icon>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="4.5" y="8.5" width="11" height="8" rx="1.2" />
      <path d="M7 8.5V6.8a3 3 0 0 1 6 0v1.7" />
    </Icon>
  );
}

export function UnlockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="4.5" y="8.5" width="11" height="8" rx="1.2" />
      <path d="M7 8.5V6.8a3 3 0 0 1 5.6-1.4" />
    </Icon>
  );
}

export function ShortcutsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2.5" y="6" width="15" height="8" rx="1.4" />
      <path d="M5.5 9h.01M8 9h.01M10.5 9h.01M13 9h.01M15.5 9h.01M6 11.5h8" />
    </Icon>
  );
}
