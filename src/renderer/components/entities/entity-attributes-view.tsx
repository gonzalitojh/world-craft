import { Fragment, useId } from 'react';

import type { EntityFieldDefinition } from '../../../shared/contracts/entity-types';
import type { EntitySummary } from '../../../shared/contracts/entities';
import type { EntityFieldValue } from '../../../shared/entity-types/fields';
import { useI18n } from '../../i18n/provider';

export interface EntityAttributesViewProps {
  readonly fields: readonly EntityFieldDefinition[];
  readonly values: Readonly<Record<string, EntityFieldValue>>;
  readonly candidates: readonly EntitySummary[];
  readonly onOpenEntity: (entityId: string) => void;
}

/** Campos de la plantilla reunidos bajo una misma sección (o bajo ninguna). */
export interface EntityFieldSectionGroup {
  readonly section: string | undefined;
  readonly fields: readonly EntityFieldDefinition[];
}

function isEmptyValue(value: EntityFieldValue | undefined): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.length === 0)
  );
}

/**
 * Agrupa los campos por sección en una sola pasada.
 *
 * Vive aquí y lo comparte la edición (`entity-attributes-fields`) porque este
 * archivo no importa controles de formulario: así la vista de lectura no
 * arrastra la edición solo por agrupar. La clave es el texto de `section`
 * recortado por los extremos (defensivo ante objetos construidos sin pasar la
 * validación, que ya normaliza `''` a `undefined`); no se tocan mayúsculas,
 * acentos ni espacios internos, así que dos textos distintos son dos grupos.
 * El orden de cada grupo es el de su primera aparición (orden de `Map`) y el
 * de sus campos, el de la plantilla.
 */
export function groupEntityFieldsBySection(
  fields: readonly EntityFieldDefinition[],
): readonly EntityFieldSectionGroup[] {
  const groups = new Map<string | undefined, EntityFieldDefinition[]>();

  for (const field of fields) {
    const trimmed =
      typeof field.section === 'string' ? field.section.trim() : '';
    const section = trimmed.length === 0 ? undefined : trimmed;
    const group = groups.get(section);

    if (group === undefined) {
      groups.set(section, [field]);
    } else {
      group.push(field);
    }
  }

  return Array.from(groups, ([section, groupFields]) => ({
    section,
    fields: groupFields,
  }));
}

function EntityAttributesGroupSection({
  group,
  values,
  candidateMap,
  onOpenEntity,
}: {
  readonly group: EntityFieldSectionGroup;
  readonly values: Readonly<Record<string, EntityFieldValue>>;
  readonly candidateMap: ReadonlyMap<string, EntitySummary>;
  readonly onOpenEntity: (entityId: string) => void;
}) {
  const { messages, formats } = useI18n();
  const headingId = useId();

  const formatDateValue = (value: string): string | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return null;
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (Number.isNaN(date.getTime())) {
      return null;
    }

    // Las fechas de campo son días sin hora: se formatean en UTC para que el
    // día no cambie según la zona del equipo (C11). `dateStyle` se repite
    // porque las opciones pasadas sustituyen a las de reserva.
    return formats.formatDate(date, {
      dateStyle: 'medium',
      timeZone: 'UTC',
    });
  };

  return (
    <section
      className="wc-page__section"
      aria-labelledby={group.section === undefined ? undefined : headingId}
    >
      {group.section === undefined ? null : (
        <h4 className="wc-page__section-title" id={headingId}>
          {group.section}
        </h4>
      )}
      <dl className="wc-attributes-view">
        {group.fields.map((field) => {
          const value = values[field.key];

          if (field.type === 'reference' && typeof value === 'string') {
            const candidate = candidateMap.get(value);

            return (
              <Fragment key={field.key}>
                <dt>{field.label}</dt>
                <dd>
                  {candidate === undefined ? (
                    <span className="wc-attributes-view__missing">
                      {messages.entities.detail.referenceMissing}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="wc-attributes-view__reference"
                      onClick={() => {
                        onOpenEntity(candidate.id);
                      }}
                    >
                      {candidate.name}
                    </button>
                  )}
                </dd>
              </Fragment>
            );
          }

          let rendered: string;

          if (field.type === 'number' && typeof value === 'number') {
            rendered = formats.formatNumber(value);
          } else if (field.type === 'date' && typeof value === 'string') {
            rendered = formatDateValue(value) ?? value;
          } else if (field.type === 'select' && typeof value === 'string') {
            rendered =
              field.options.find((option) => option.value === value)?.label ??
              value;
          } else {
            rendered = String(value);
          }

          return (
            <Fragment key={field.key}>
              <dt>{field.label}</dt>
              <dd>{rendered}</dd>
            </Fragment>
          );
        })}
      </dl>
    </section>
  );
}

/**
 * Ficha técnica de los campos del tipo.
 *
 * Se lee como una lista de datos (`dl`), no como una tabla ni un formulario:
 * los números, fechas y opciones se formatean con `Intl` y las referencias se
 * convierten en enlaces internos navegables. Una referencia rota se explica en
 * lugar de quedar como un identificador sin salida. Los campos se agrupan
 * por sección en el orden de la plantilla —el mismo que en edición— y dentro
 * de cada grupo solo se muestran los que tienen valor: si todos los valores
 * de una sección están vacíos, la sección entera desaparece, sin encabezado
 * huérfano.
 */
export function EntityAttributesView({
  fields,
  values,
  candidates,
  onOpenEntity,
}: EntityAttributesViewProps) {
  // Se agrupa primero la plantilla completa para conservar el orden de
  // aparición de cada sección (como en edición) y solo después se descartan
  // los campos sin valor dentro de cada grupo.
  const groups = groupEntityFieldsBySection(fields)
    .map((group) => ({
      section: group.section,
      fields: group.fields.filter(
        (field) => !isEmptyValue(values[field.key]),
      ),
    }))
    .filter((group) => group.fields.length > 0);

  if (groups.length === 0) {
    return null;
  }

  const candidateMap = new Map(
    candidates.map((candidate) => [candidate.id, candidate]),
  );

  return (
    <div className="wc-page__section">
      {groups.map((group) => (
        <EntityAttributesGroupSection
          key={group.section ?? ''}
          group={group}
          values={values}
          candidateMap={candidateMap}
          onOpenEntity={onOpenEntity}
        />
      ))}
    </div>
  );
}
