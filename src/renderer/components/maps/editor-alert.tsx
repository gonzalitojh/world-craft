/**
 * Aviso de pantalla del editor de mapas.
 *
 * Lo comparten el host del editor (errores de carga, documento inválido), el
 * editor vectorial v3 y el raster v4. Un único patrón `.wc-alert` con
 * `role="alert"` y acciones visibles.
 */
import type { ReactNode } from 'react';

export interface EditorAlertProps {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}

export function EditorAlert({
  title,
  description,
  children,
}: EditorAlertProps) {
  return (
    <section className="wc-alert" role="alert">
      <h2 className="wc-alert__title">{title}</h2>
      <p>{description}</p>
      <div className="wc-alert__actions">{children}</div>
    </section>
  );
}
