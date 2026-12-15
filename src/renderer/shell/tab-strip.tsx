import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import type { EntityTypeColor } from '../../shared/contracts/entity-types';

import { cx } from '../lib/class-names';

/**
 * Tonos de la franja de color de una pestaña: las categorías propias del
 * shell (`world` y `map`) más los colores de tipo de entidad.
 */
export type TabStripTone = 'world' | 'map' | EntityTypeColor;

/** Pestaña presentada en la tira del shell. */
export interface TabStripItem {
  /** Clave estable de la pestaña abierta. */
  readonly key: string;
  /** Título visible y nombre accesible de la pestaña. */
  readonly title: string;
  /** Si la pestaña ofrece botón de cierre. */
  readonly closable: boolean;
  /**
   * Icono decorativo previo al título; el nombre accesible sigue siendo el
   * título. Si falta, no se pinta ningún icono.
   */
  readonly icon?: ReactNode;
  /**
   * Tono de la franja de color del borde izquierdo. Si falta, no se pinta
   * franja (el color nunca es el único indicador: convive con icono y título).
   */
  readonly tone?: TabStripTone;
}

export interface TabStripProps {
  readonly items: readonly TabStripItem[];
  /** Clave de la pestaña activa; si falta, ninguna pestaña queda activa. */
  readonly activeKey?: string | undefined;
  /** Nombre accesible de la tira de pestañas. */
  readonly label: string;
  /** Nombre accesible del botón de cierre a partir del título de la pestaña. */
  readonly closeLabel: (title: string) => string;
  readonly onActivate: (key: string) => void;
  readonly onClose: (key: string) => void;
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m6 6 8 8M14 6l-8 8" />
    </svg>
  );
}

/**
 * Tira de pestañas del shell.
 *
 * Es presentacional: no conoce el modelo de pestañas ni decide qué se cierra;
 * recibe los ítems ya resueltos (clave, título, icono y tono opcionales y si son
 * cerrables) y avisa con
 * `onActivate` y `onClose`. Toda la copia llega por props para no atar el
 * componente a las claves de i18n.
 *
 * Sigue el patrón ARIA `tablist`/`tab` con tabindex móvil: solo la pestaña
 * activa entra en el orden de tabulación (o la primera si no hay activa).
 * Las flechas Izquierda/Derecha (con vuelta) e Inicio/Fin mueven el foco;
 * Enter y Espacio activan la pestaña enfocada, y Supr cierra la activa si es
 * cerrable. Cada pestaña cerrable lleva
 * su botón de cierre como hermano del área de activación, con nombre accesible
 * propio, para no anidar acciones.
 */
export function TabStrip({
  items,
  activeKey,
  label,
  closeLabel,
  onActivate,
  onClose,
}: TabStripProps) {
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());

  // La tira desborda en horizontal: al cambiar la activa se desplaza para
  // dejarla visible, sin mover el foco del usuario.
  useEffect(() => {
    if (activeKey === undefined) {
      return;
    }

    tabRefs.current.get(activeKey)?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [activeKey]);

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    const item = items[index];

    if (item === undefined) {
      return;
    }

    const lastIndex = items.length - 1;
    let nextIndex: number;

    switch (event.key) {
      case 'ArrowRight':
        nextIndex = index >= lastIndex ? 0 : index + 1;
        break;
      case 'ArrowLeft':
        nextIndex = index <= 0 ? lastIndex : index - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = lastIndex;
        break;
      case 'Delete':
        if (item.key === activeKey && item.closable) {
          event.preventDefault();
          onClose(item.key);
        }
        return;
      default:
        return;
    }

    event.preventDefault();

    const next = items[nextIndex];

    if (next !== undefined) {
      tabRefs.current.get(next.key)?.focus();
    }
  };

  const hasActive = items.some((item) => item.key === activeKey);

  return (
    <div className="wc-tab-strip" role="tablist" aria-label={label}>
      {items.map((item, index) => {
        const selected = item.key === activeKey;

        return (
          <div
            key={item.key}
            role="presentation"
            data-tab-tone={item.tone}
            className={cx(
              'wc-tab-strip__item',
              selected && 'wc-tab-strip__item--active',
            )}
          >
            <button
              ref={(element) => {
                if (element === null) {
                  tabRefs.current.delete(item.key);
                } else {
                  tabRefs.current.set(item.key, element);
                }
              }}
              type="button"
              role="tab"
              className="wc-tab-strip__tab"
              aria-selected={selected}
              tabIndex={selected || (!hasActive && index === 0) ? 0 : -1}
              onClick={() => {
                onActivate(item.key);
              }}
              onKeyDown={(event) => {
                handleKeyDown(event, index);
              }}
            >
              {item.icon === undefined ? null : (
                <span className="wc-tab-strip__icon" aria-hidden="true">
                  {item.icon}
                </span>
              )}
              <span className="wc-tab-strip__title">{item.title}</span>
            </button>
            {item.closable ? (
              <button
                type="button"
                className="wc-tab-strip__close"
                aria-label={closeLabel(item.title)}
                onClick={() => {
                  onClose(item.key);
                }}
              >
                <CloseIcon />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
