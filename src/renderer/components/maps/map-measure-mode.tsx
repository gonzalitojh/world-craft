/**
 * Selector de modo de la herramienta Medir (#162).
 *
 * Dos opciones excluyentes (`role="radio"`) dentro de un `role="radiogroup"`
 * con tabindex móvil. Se usan botones, no `input[type=radio]`, para que los
 * atajos globales `M` y `Esc` sigan llegando al editor con el foco dentro.
 */
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';

import type { MapEditorMeasureMode } from '../../maps/editor/measure';
import { useI18n } from '../../i18n/provider';

/** Modos en el orden de tabulación y de las flechas. */
const MEASURE_MODES: readonly MapEditorMeasureMode[] = ['distance', 'area'];

export interface MapMeasureModeProps {
  readonly mode: MapEditorMeasureMode;
  readonly onSelect: (mode: MapEditorMeasureMode) => void;
}

export function MapMeasureMode({ mode, onSelect }: MapMeasureModeProps) {
  const { messages } = useI18n();
  const copy = messages.maps.editor.measure;
  const groupRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<
    Partial<Record<MapEditorMeasureMode, HTMLButtonElement | null>>
  >({});
  /** El foco estuvo dentro y puede perderse al desmontar el selector. */
  const hadFocusRef = useRef(false);

  useEffect(() => {
    const group = groupRef.current;

    return () => {
      if (group === null || !hadFocusRef.current) {
        return;
      }

      hadFocusRef.current = false;

      // Regla de desmontaje: al conmutador Medir de la banda o, si está
      // deshabilitado, al lienzo. Nunca se deja el foco en `body`.
      const toggle = document.querySelector<HTMLButtonElement>(
        '[data-tool="measure"]',
      );

      if (toggle !== null && !toggle.disabled) {
        toggle.focus();

        return;
      }

      document
        .querySelector<HTMLElement>('.maplibregl-canvas-container')
        ?.focus();
    };
  }, []);

  const select = (next: MapEditorMeasureMode): void => {
    if (next === mode) {
      return;
    }

    onSelect(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': {
        event.preventDefault();
        const index = MEASURE_MODES.indexOf(mode);
        const next = MEASURE_MODES[(index + 1) % MEASURE_MODES.length];

        if (next !== undefined) {
          optionRefs.current[next]?.focus();
          select(next);
        }

        return;
      }
      case 'ArrowLeft':
      case 'ArrowUp': {
        event.preventDefault();
        const index = MEASURE_MODES.indexOf(mode);
        const next =
          MEASURE_MODES[
            (index - 1 + MEASURE_MODES.length) % MEASURE_MODES.length
          ];

        if (next !== undefined) {
          optionRefs.current[next]?.focus();
          select(next);
        }

        return;
      }
      case 'Home': {
        event.preventDefault();
        optionRefs.current.distance?.focus();
        select('distance');

        return;
      }
      case 'End': {
        event.preventDefault();
        optionRefs.current.area?.focus();
        select('area');

        return;
      }
      case ' ':
      case 'Enter': {
        event.preventDefault();
        const target = (event.target as HTMLElement).dataset
          .measureModeOption as MapEditorMeasureMode | undefined;

        if (target !== undefined) {
          select(target);
        }

        return;
      }
      default:
        return;
    }
  };

  return (
    <div
      ref={groupRef}
      className="wc-measure-mode"
      role="radiogroup"
      aria-label={copy.modeGroup}
      data-measure-mode-selector="true"
      onKeyDown={handleKeyDown}
      onFocus={() => {
        hadFocusRef.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;

        // Un desmontaje desenfoca el grupo cuando ya no está conectado: se
        // conserva la marca para devolver el foco al conmutador Medir.
        if (
          groupRef.current?.isConnected === true &&
          !(next instanceof Node && groupRef.current.contains(next))
        ) {
          hadFocusRef.current = false;
        }
      }}
    >
      {MEASURE_MODES.map((value) => (
        <button
          key={value}
          ref={(element) => {
            optionRefs.current[value] = element;
          }}
          type="button"
          role="radio"
          aria-checked={mode === value}
          tabIndex={mode === value ? 0 : -1}
          className="wc-measure-mode__option"
          data-measure-mode-option={value}
          onClick={() => {
            select(value);
          }}
        >
          {value === 'distance' ? copy.distance : copy.area}
        </button>
      ))}
    </div>
  );
}
