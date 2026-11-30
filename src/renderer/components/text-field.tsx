import {
  useId,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

import { cx } from '../lib/class-names';
import { useMessages } from '../i18n/provider';

export interface TextFieldProps {
  /** Etiqueta visible; nunca se sustituye por un placeholder. */
  readonly label: string;
  /** Texto de ayuda asociado al campo. */
  readonly hint?: string | undefined;
  /** Error asociado al campo; marca el control como inválido. */
  readonly error?: string | undefined;
  /** Marca el control como inválido sin pintar un error propio. */
  readonly invalid?: boolean;
  /** Ids externos que describen el campo, además de la ayuda y el error. */
  readonly describedBy?: string | undefined;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  /** Identificador explícito; si falta se genera con `useId`. */
  readonly id?: string;
  readonly name?: string;
  readonly type?: 'text' | 'search' | 'email' | 'url' | 'number' | 'date';
  readonly placeholder?: string;
  readonly autoComplete?: string;
  readonly spellCheck?: boolean;
  readonly autoFocus?: boolean;
  /** Recibe el foco cuando se abre un diálogo, sin depender del orden del DOM. */
  readonly autoFocusOnOpen?: boolean;
  readonly maxLength?: number;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  readonly onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly className?: string;
}

/**
 * Campo de texto con etiqueta, ayuda y error accesibles.
 *
 * Acepta uso controlado (`value` + `onChange`) o no controlado
 * (`defaultValue`). La ayuda y el error se enlazan con `aria-describedby` y el
 * error activa `aria-invalid`, de modo que el lector de pantalla anuncia la
 * causa y no solo el color del borde.
 */
export function TextField({
  label,
  hint,
  error,
  invalid = false,
  describedBy: describedByProp,
  required = false,
  disabled = false,
  readOnly = false,
  id,
  name,
  type = 'text',
  placeholder,
  autoComplete,
  spellCheck,
  autoFocus = false,
  autoFocusOnOpen = false,
  maxLength,
  value,
  defaultValue,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  className,
}: TextFieldProps) {
  const messages = useMessages();
  const generatedId = useId();
  const fieldId = id ?? `wc-field-${generatedId}`;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;

  const describedBy = [
    hint ? hintId : null,
    error ? errorId : null,
    describedByProp === undefined || describedByProp.length === 0
      ? null
      : describedByProp,
  ]
    .filter((entry): entry is string => entry !== null)
    .join(' ');

  const valueProps =
    value === undefined ? { defaultValue } : { value, onChange };

  return (
    <div
      className={cx('wc-field', error ? 'wc-field--invalid' : false, className)}
    >
      <label className="wc-field__label" htmlFor={fieldId}>
        {label}
        {required ? (
          <>
            {' '}
            <span className="wc-field__required" aria-hidden="true">
              {messages.components.form.requiredMark}
            </span>
          </>
        ) : null}
      </label>
      <input
        {...valueProps}
        id={fieldId}
        name={name}
        type={type}
        className="wc-field__control"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        placeholder={placeholder}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        autoFocus={autoFocus}
        data-autofocus={autoFocus || autoFocusOnOpen ? 'true' : undefined}
        maxLength={maxLength}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        aria-invalid={error !== undefined || invalid ? true : undefined}
        aria-describedby={describedBy.length > 0 ? describedBy : undefined}
      />
      {hint ? (
        <p className="wc-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="wc-field__error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
