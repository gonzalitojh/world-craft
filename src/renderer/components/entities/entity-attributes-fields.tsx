import type {
  EntityFieldDefinition,
  EntitySelectOption,
} from '../../../shared/contracts/entity-types';
import {
  ENTITY_CUSTOM_FIELDS_MAX,
  normalizeEntityCustomFieldLabel,
  type EntityCustomField,
  type EntitySummary,
} from '../../../shared/contracts/entities';
import type { EntityFieldValue } from '../../../shared/entity-types/fields';
import { Button } from '../button';
import { SelectField } from '../select-field';
import { TextField } from '../text-field';
import { useI18n } from '../../i18n/provider';
import { groupEntityFieldsBySection } from './entity-attributes-view';

export interface EntityAttributesFieldsProps {
  readonly fields: readonly EntityFieldDefinition[];
  readonly values: Readonly<Record<string, EntityFieldValue>>;
  readonly candidates: readonly EntitySummary[];
  readonly errors: Readonly<Record<string, string>>;
  readonly disabled: boolean;
  readonly onChange: (key: string, value: EntityFieldValue | undefined) => void;
  readonly customFields: readonly EntityCustomField[];
  readonly onCustomFieldAdd: () => void;
  readonly onCustomFieldLabelChange: (id: string, label: string) => void;
  readonly onCustomFieldValueChange: (id: string, value: string) => void;
  readonly onCustomFieldRemove: (id: string) => void;
}

/** Clave de error de la etiqueta de un campo propio. */
export function customFieldLabelErrorKey(id: string): string {
  return `custom-field-label:${id}`;
}

/** Clave de error del valor de un campo propio. */
export function customFieldValueErrorKey(id: string): string {
  return `custom-field-value:${id}`;
}

/**
 * Campos dinámicos de la plantilla del tipo y campos propios de la ficha.
 *
 * Cada control reutiliza los componentes accesibles del sistema de diseño. Los
 * campos `reference` solo ofrecen fichas vivas del mismo mundo y, si el campo
 * declara un tipo de destino, se limita a ese tipo. Los campos se pintan
 * agrupados por sección (con encabezado solo en las secciones nombradas),
 * cada grupo con su propia rejilla de formulario. Debajo se editan siempre los
 * campos propios, aunque el tipo no defina ninguno.
 */
export function EntityAttributesFields({
  fields,
  values,
  candidates,
  errors,
  disabled,
  onChange,
  customFields,
  onCustomFieldAdd,
  onCustomFieldLabelChange,
  onCustomFieldValueChange,
  onCustomFieldRemove,
}: EntityAttributesFieldsProps) {
  const { messages } = useI18n();

  // El control por campo se extrae a una función para no reindentar todo el
  // `switch` al anidar el mapa de campos dentro de cada grupo; los controles,
  // sus ids y las conversiones de vacío no cambian.
  const renderField = (field: EntityFieldDefinition) => {
    const value = values[field.key];
    const error = errors[field.key];

    switch (field.type) {
      case 'text':
        return (
          <TextField
            key={field.key}
            id={`wc-attribute-${field.key}`}
            label={field.label}
            hint={
              field.maxLength === undefined
                ? undefined
                : messages.entities.attributes.textMax(field.maxLength)
            }
            value={typeof value === 'string' ? value : ''}
            {...(field.maxLength === undefined
              ? {}
              : { maxLength: field.maxLength })}
            error={error}
            disabled={disabled}
            required={field.required}
            onChange={(event) => {
              onChange(
                field.key,
                event.target.value.length === 0
                  ? undefined
                  : event.target.value,
              );
            }}
          />
        );

      case 'number':
        return (
          <TextField
            key={field.key}
            id={`wc-attribute-${field.key}`}
            label={field.label}
            type="number"
            value={typeof value === 'number' ? String(value) : ''}
            error={error}
            disabled={disabled}
            required={field.required}
            onChange={(event) => {
              const raw = event.target.value;
              onChange(field.key, raw.length === 0 ? undefined : Number(raw));
            }}
          />
        );

      case 'date':
        return (
          <TextField
            key={field.key}
            id={`wc-attribute-${field.key}`}
            label={field.label}
            type="date"
            value={typeof value === 'string' ? value : ''}
            error={error}
            disabled={disabled}
            required={field.required}
            onChange={(event) => {
              onChange(
                field.key,
                event.target.value.length === 0
                  ? undefined
                  : event.target.value,
              );
            }}
          />
        );

      case 'select':
        return (
          <SelectField
            key={field.key}
            id={`wc-attribute-${field.key}`}
            label={field.label}
            value={typeof value === 'string' ? value : ''}
            error={error}
            disabled={disabled}
            required={field.required}
            options={[
              {
                value: '',
                label: messages.entities.attributes.emptyOption,
              },
              ...field.options.map((option: EntitySelectOption) => ({
                value: option.value,
                label: option.label,
              })),
            ]}
            onChange={(event) => {
              onChange(
                field.key,
                event.target.value.length === 0
                  ? undefined
                  : event.target.value,
              );
            }}
          />
        );

      case 'reference': {
        const filtered = candidates.filter(
          (candidate) =>
            field.targetTypeKey === undefined ||
            candidate.typeKey === field.targetTypeKey,
        );
        const options = [
          {
            value: '',
            label: messages.entities.attributes.referenceEmpty,
          },
          ...filtered.map((candidate) => ({
            value: candidate.id,
            label: `${candidate.name} · ${candidate.typeName}`,
          })),
        ];

        return (
          <SelectField
            key={field.key}
            id={`wc-attribute-${field.key}`}
            label={field.label}
            value={typeof value === 'string' ? value : ''}
            hint={
              filtered.length === 0
                ? messages.entities.attributes.referenceNone
                : undefined
            }
            error={error}
            disabled={disabled || filtered.length === 0}
            required={field.required}
            options={options}
            onChange={(event) => {
              onChange(
                field.key,
                event.target.value.length === 0
                  ? undefined
                  : event.target.value,
              );
            }}
          />
        );
      }
    }
  };

  const groups = groupEntityFieldsBySection(fields);

  return (
    <div className="wc-page__section">
      {fields.length === 0 ? (
        <p className="wc-page__section-lead">
          {messages.entities.detail.attributesEmpty}
        </p>
      ) : (
        groups.map((group) => (
          <section
            key={group.section ?? ''}
            className="wc-page__section"
            aria-label={group.section}
          >
            {group.section === undefined ? null : (
              <h4 className="wc-page__section-title">{group.section}</h4>
            )}
            <div className="wc-form-grid">
              {group.fields.map((field) => renderField(field))}
            </div>
          </section>
        ))
      )}

      <div
        className="wc-page__section"
        role="group"
        aria-label={messages.entities.detail.customFieldsTitle}
      >
        <h4 className="wc-page__section-title">
          {messages.entities.detail.customFieldsTitle}
        </h4>
        {customFields.map((field) => {
          const label = normalizeEntityCustomFieldLabel(field.label);

          return (
            <div
              key={field.id}
              data-custom-field={field.id}
              className="wc-field-group"
            >
              <div className="wc-form-grid">
                <TextField
                  id={`wc-custom-field-label-${field.id}`}
                  label={messages.entities.detail.customFieldLabelLabel}
                  value={field.label}
                  error={errors[customFieldLabelErrorKey(field.id)]}
                  disabled={disabled}
                  onChange={(event) => {
                    onCustomFieldLabelChange(field.id, event.target.value);
                  }}
                />
                <TextField
                  id={`wc-custom-field-value-${field.id}`}
                  label={messages.entities.detail.customFieldValueLabel}
                  value={field.value}
                  error={errors[customFieldValueErrorKey(field.id)]}
                  disabled={disabled}
                  onChange={(event) => {
                    onCustomFieldValueChange(field.id, event.target.value);
                  }}
                />
              </div>
              <div className="wc-field-group__actions">
                <Button
                  id={`wc-custom-field-remove-${field.id}`}
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={messages.entities.detail.customFieldRemoveNamed(
                    label.length === 0
                      ? messages.entities.detail.customFieldUntitled
                      : label,
                  )}
                  onClick={() => {
                    onCustomFieldRemove(field.id);
                  }}
                >
                  {messages.entities.detail.customFieldRemove}
                </Button>
              </div>
            </div>
          );
        })}
        <div className="wc-field-group__actions">
          <Button
            id="wc-entity-add-custom-field"
            variant="secondary"
            size="sm"
            disabled={
              disabled || customFields.length >= ENTITY_CUSTOM_FIELDS_MAX
            }
            onClick={onCustomFieldAdd}
          >
            {messages.entities.detail.customFieldAdd}
          </Button>
        </div>
      </div>
    </div>
  );
}
