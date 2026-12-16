import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { cx } from '../lib/class-names';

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
}

/**
 * Acciones del menú contextual de una pestaña.
 *
 * La tira no decide guardias ni modifica el modelo: solo invoca las acciones
 * que le pasa el shell. Una acción sin callback no se ofrece en el menú.
 */
export interface TabStripContextMenu {
  /** Nombre accesible del menú. */
  readonly label: string;
  /** Etiqueta de la acción que cierra todas las pestañas de elemento. */
  readonly closeAllLabel: string;
  /** Etiqueta de la acción que cierra las demás conservando la pulsada. */
  readonly closeOthersLabel: string;
  /** Cierra todas las pestañas de elemento. */
  readonly onCloseAll?: (() => void) | undefined;
  /** Cierra las demás pestañas conservando la clave indicada. */
  readonly onCloseOthers?: ((key: string) => void) | undefined;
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
  /**
   * Menú contextual de las pestañas. Sin él (o sin acciones disponibles) el
   * clic derecho no abre nada.
   */
  readonly contextMenu?: TabStripContextMenu | undefined;
}

/** Menú contextual abierto y punto del viewport donde se pulsó. */
interface OpenContextMenu {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

/** Posición ya recortada al viewport. */
interface MenuPosition {
  readonly top: number;
  readonly left: number;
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
 * recibe los ítems ya resueltos (clave, título, icono opcionales y si son
 * cerrables) y avisa con `onActivate` y `onClose`. Toda la copia llega por
 * props para no atar el componente a las claves de i18n.
 *
 * Sigue el patrón ARIA `tablist`/`tab` con tabindex móvil: solo la pestaña
 * activa entra en el orden de tabulación (o la primera si no hay activa).
 * Las flechas Izquierda/Derecha (con vuelta) e Inicio/Fin mueven el foco;
 * Enter y Espacio activan la pestaña enfocada, y Supr cierra la activa si es
 * cerrable. Cada pestaña cerrable lleva
 * su botón de cierre como hermano del área de activación, con nombre accesible
 * propio, para no anidar acciones.
 *
 * El clic derecho sobre una pestaña cerrable abre un menú contextual con las
 * acciones de cierre masivo que exponga `contextMenu`; se cierra con Escape,
 * clic fuera, pérdida de foco o desplazamiento sin ejecutar nada.
 */
export function TabStrip({
  items,
  activeKey,
  label,
  closeLabel,
  onActivate,
  onClose,
  contextMenu,
}: TabStripProps) {
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<OpenContextMenu | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);

  // Si la pestaña objetivo desaparece mientras el menú está abierto (por
  // ejemplo, al cerrarse la última pestaña desde otro sitio), el menú deja de
  // mostrarse sin esperar a un efecto.
  const openMenu =
    menu !== null &&
    items.some((item) => item.key === menu.key && item.closable)
      ? menu
      : null;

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

  // El menú se posiciona respecto al viewport y se recorta para no salirse
  // por ningún borde. En el primer render se mide oculto.
  useLayoutEffect(() => {
    if (openMenu === null) {
      return;
    }

    const list = menuRef.current;

    if (list === null) {
      return;
    }

    const margin = 8;
    const rect = list.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const left = Math.min(
      Math.max(openMenu.x, margin),
      Math.max(margin, viewportWidth - margin - rect.width),
    );
    const top = Math.min(
      Math.max(openMenu.y, margin),
      Math.max(margin, viewportHeight - margin - rect.height),
    );

    setMenuPosition((current) =>
      current?.top === top && current.left === left ? current : { top, left },
    );
  }, [openMenu]);

  // Al abrirse, el foco entra en el primer ítem para poder usar el teclado.
  useEffect(() => {
    if (openMenu === null || menuPosition === null) {
      return;
    }

    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus();
  }, [openMenu, menuPosition]);

  // Cierre global: clic fuera, Escape, pérdida de foco, scroll o resize.
  useEffect(() => {
    if (openMenu === null) {
      return;
    }

    const targetKey = openMenu.key;

    const close = (): void => {
      setMenu(null);
    };
    const handlePointerDown = (event: globalThis.MouseEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        menuRef.current?.contains(target) !== true
      ) {
        close();
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      setMenu(null);
      tabRefs.current.get(targetKey)?.focus();
    };
    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target;

      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }

      close();
    };
    const handleScroll = (event: Event): void => {
      const target = event.target;

      // El desplazamiento del propio menú no lo cierra.
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }

      close();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', close);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [openMenu]);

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

  const handleContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    item: TabStripItem,
  ): void => {
    // Nunca se muestra el menú nativo del navegador sobre una pestaña.
    event.preventDefault();

    if (!item.closable || contextMenu === undefined) {
      return;
    }

    const canCloseAll = contextMenu.onCloseAll !== undefined;
    const canCloseOthers =
      contextMenu.onCloseOthers !== undefined &&
      items.some((other) => other.closable && other.key !== item.key);

    if (!canCloseAll && !canCloseOthers) {
      return;
    }

    setMenuPosition(null);
    setMenu({ key: item.key, x: event.clientX, y: event.clientY });
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Tab') {
      setMenu(null);
      return;
    }

    const actions = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ) ?? [],
    );

    if (actions.length === 0) {
      return;
    }

    const active = document.activeElement;
    const current =
      active instanceof HTMLButtonElement ? actions.indexOf(active) : -1;
    let nextIndex: number;

    switch (event.key) {
      case 'ArrowDown':
        nextIndex = current < 0 ? 0 : (current + 1) % actions.length;
        break;
      case 'ArrowUp':
        nextIndex = current <= 0 ? actions.length - 1 : current - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = actions.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    actions[nextIndex]?.focus();
  };

  const hasActive = items.some((item) => item.key === activeKey);
  const menuTarget =
    openMenu === null
      ? undefined
      : items.find((item) => item.key === openMenu.key);
  const showCloseAll =
    menuTarget !== undefined && contextMenu?.onCloseAll !== undefined;
  const showCloseOthers =
    menuTarget !== undefined &&
    contextMenu?.onCloseOthers !== undefined &&
    items.some((item) => item.closable && item.key !== menuTarget.key);

  const runCloseAll = (): void => {
    setMenu(null);
    contextMenu?.onCloseAll?.();
  };

  const runCloseOthers = (): void => {
    const key = openMenu?.key;

    setMenu(null);

    if (key !== undefined) {
      contextMenu?.onCloseOthers?.(key);
    }
  };

  return (
    <div className="wc-tab-strip" role="tablist" aria-label={label}>
      {items.map((item, index) => {
        const selected = item.key === activeKey;

        return (
          <div
            key={item.key}
            role="presentation"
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
              onContextMenu={(event) => {
                handleContextMenu(event, item);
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
      {openMenu === null || contextMenu === undefined
        ? null
        : createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={contextMenu.label}
              className="wc-menu__list"
              style={{
                top: menuPosition?.top,
                left: menuPosition?.left,
                visibility: menuPosition === null ? 'hidden' : 'visible',
              }}
              onKeyDown={handleMenuKeyDown}
              onBlur={(event) => {
                const next = event.relatedTarget;

                if (
                  next instanceof Node &&
                  event.currentTarget.contains(next)
                ) {
                  return;
                }

                setMenu(null);
              }}
            >
              {showCloseAll ? (
                <button
                  type="button"
                  role="menuitem"
                  className="wc-menu__item"
                  onClick={runCloseAll}
                >
                  <span className="wc-menu__item-label">
                    {contextMenu.closeAllLabel}
                  </span>
                </button>
              ) : null}
              {showCloseOthers ? (
                <button
                  type="button"
                  role="menuitem"
                  className="wc-menu__item"
                  onClick={runCloseOthers}
                >
                  <span className="wc-menu__item-label">
                    {contextMenu.closeOthersLabel}
                  </span>
                </button>
              ) : null}
            </div>,
            document.body,
          )}
    </div>
  );
}
