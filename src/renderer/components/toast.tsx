import { useEffect, useState } from 'react';

import { useMessages } from '../i18n/provider';
import { IconButton } from './icon-button';

export type ToastTone = 'info' | 'success' | 'error';

/**
 * Duración en milisegundos antes de que cada aviso se cierre solo.
 *
 * Los errores duran más para dar margen a leerlos. Se exporta para poder
 * ajustarla y probarla con temporizadores falsos.
 */
export const TOAST_DURATIONS_MS: Readonly<Record<ToastTone, number>> = {
  info: 5000,
  success: 5000,
  error: 8000,
};

export interface Toast {
  readonly id: string;
  readonly tone: ToastTone;
  readonly message: string;
}

export interface ToastRegionProps {
  readonly toasts: readonly Toast[];
  readonly onDismiss: (id: string) => void;
  readonly label?: string;
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      focusable="false"
    >
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

function ToneIcon({ tone }: { readonly tone: ToastTone }) {
  if (tone === 'success') {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M6.6 10.2l2.2 2.2 4.6-4.6" />
      </svg>
    );
  }

  if (tone === 'error') {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6.2v4.6" />
        <circle cx="10" cy="13.8" r="0.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <circle cx="10" cy="10" r="7" />
      <path d="M10 9v4.2" />
      <circle cx="10" cy="6.4" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Un aviso con su propio temporizador de autocierre.
 *
 * La cuenta se pausa mientras el puntero está encima o el foco vive dentro del
 * aviso (incluida la X), y al salir vuelve a empezar entera. El cierre manual
 * desmonta el aviso y el efecto limpia el temporizador pendiente.
 */
function ToastItem({
  toast,
  onDismiss,
}: {
  readonly toast: Toast;
  readonly onDismiss: (id: string) => void;
}) {
  const messages = useMessages();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) {
      return;
    }

    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, TOAST_DURATIONS_MS[toast.tone]);

    return () => {
      window.clearTimeout(timer);
    };
  }, [onDismiss, paused, toast.id, toast.tone]);

  return (
    <li
      className={`wc-toast wc-toast--${toast.tone}`}
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={(event) => {
        // Solo reanuda cuando el foco abandona el aviso: moverse entre sus
        // controles (por ejemplo, de la X al propio aviso) sigue en pausa.
        const next = event.relatedTarget;

        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          setFocused(false);
        }
      }}
    >
      <span className="wc-toast__icon" aria-hidden="true">
        <ToneIcon tone={toast.tone} />
      </span>
      <span className="wc-toast__message">
        <span className="wc-visually-hidden">
          {messages.components.toast.tones[toast.tone]}:{' '}
        </span>
        {toast.message}
      </span>
      <IconButton
        className="wc-toast__close"
        label={messages.components.toast.dismissTone(
          messages.components.toast.tones[toast.tone],
        )}
        icon={<CloseIcon />}
        size="sm"
        onClick={() => {
          onDismiss(toast.id);
        }}
      />
    </li>
  );
}

/**
 * Región de avisos con `aria-live`, cierre manual y autocierre.
 *
 * Cada aviso se cierra solo tras unos segundos, pero la cuenta se pausa con el
 * puntero encima o el foco dentro, de modo que nadie pierde un mensaje por
 * leerlo despacio. El tono se anuncia con una etiqueta oculta («Información»,
 * «Éxito», «Error») y un icono decorativo; el color nunca es el único
 * indicador.
 */
export function ToastRegion({ toasts, onDismiss, label }: ToastRegionProps) {
  const messages = useMessages();
  const regionLabel = label ?? messages.components.toast.regionLabel;

  return (
    <div
      className="wc-toast-region"
      role="status"
      aria-live="polite"
      aria-atomic="false"
      aria-label={regionLabel}
    >
      <ul className="wc-toast-list">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
        ))}
      </ul>
    </div>
  );
}
