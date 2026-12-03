import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_NAME_MAX_LENGTH,
  type MapCreateInput,
  type MapDetail,
  type MapUpdateInput,
} from '../../../shared/contracts/maps';
import { MAP_DOCUMENT_V4_CANVAS_PRESET } from '../../../shared/maps/document-v4';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { Radio, RadioGroup } from '../radio';
import { TextAreaField } from '../text-area-field';
import { TextField } from '../text-field';

/** Resultado de guardar desde el diálogo. */
export type MapFormSubmitResult = 'saved' | 'name-taken' | 'failed';

export interface MapFormDialogProps {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  readonly worldId: string;
  readonly map?: MapDetail | null;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (
    input: MapCreateInput | MapUpdateInput,
  ) => Promise<MapFormSubmitResult>;
}

interface FormValues {
  readonly name: string;
  readonly description: string;
  readonly documentVersion: 3 | 4;
}

interface FormErrors {
  name?: string;
  description?: string;
  form?: string;
}

function initialValues(map: MapDetail | null | undefined): FormValues {
  return {
    name: map?.name ?? '',
    description: map?.description ?? '',
    documentVersion: 3,
  };
}

/**
 * Diálogo de creación y edición de los metadatos de un mapa.
 *
 * No ofrece estilo, fondo ni miniatura: el estilo v1 se crea con el mapa y la
 * captura es una acción explícita del visor. La validación se ejecuta al enviar
 * y el nombre ocupado vuelve como error de campo.
 */
export function MapFormDialog({
  open,
  mode,
  worldId,
  map,
  pending,
  onClose,
  onSubmit,
}: MapFormDialogProps) {
  const { messages, formats } = useI18n();
  const formId = useId();
  const nameId = useId();
  const formErrorRef = useRef<HTMLParagraphElement | null>(null);
  const [values, setValues] = useState<FormValues>(() => initialValues(map));
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    if (errors.form !== undefined) {
      formErrorRef.current?.focus();
    }
  }, [errors.form]);

  const setValue = (field: 'name' | 'description', value: string): void => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors({});
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const name = values.name.trim();
    const nextErrors: FormErrors = {};

    if (name.length === 0) {
      nextErrors.name = messages.maps.form.nameRequired;
    } else if (name.length > MAP_NAME_MAX_LENGTH) {
      nextErrors.name = messages.maps.form.nameTooLong(
        formats.formatNumber(MAP_NAME_MAX_LENGTH),
      );
    }

    if (values.description.length > MAP_DESCRIPTION_MAX_LENGTH) {
      nextErrors.description = messages.maps.form.descriptionTooLong(
        formats.formatNumber(MAP_DESCRIPTION_MAX_LENGTH, { useGrouping: true }),
      );
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);

      if (nextErrors.name !== undefined) {
        document.getElementById(nameId)?.focus();
      }

      return;
    }

    const description =
      values.description.trim().length > 0 ? values.description : null;
    const outcome = await onSubmit(
      mode === 'edit' && map !== null && map !== undefined
        ? { worldId, id: map.id, name, description }
        : {
            worldId,
            name,
            description,
            documentVersion: values.documentVersion,
          },
    );

    if (outcome === 'name-taken') {
      setErrors({ name: messages.maps.form.nameTaken });
      document.getElementById(nameId)?.focus();
      return;
    }

    if (outcome === 'failed') {
      setErrors({
        form:
          mode === 'create'
            ? messages.maps.form.createError
            : messages.maps.form.editError,
      });
    }
  };

  const title =
    mode === 'create'
      ? messages.maps.form.createTitle
      : messages.maps.form.editTitle;
  const submitLabel =
    mode === 'create'
      ? messages.maps.form.createSubmit
      : messages.maps.form.editSubmit;
  const descriptionCount = formats.formatNumber(values.description.length);
  const descriptionMax = formats.formatNumber(MAP_DESCRIPTION_MAX_LENGTH, {
    useGrouping: true,
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      dismissible={!pending}
      busy={pending}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {messages.maps.form.cancel}
          </Button>
          <Button type="submit" form={formId} loading={pending}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        className="wc-form wc-map-form"
        id={formId}
        onSubmit={handleSubmit}
        noValidate
      >
        {mode === 'create' ? <p>{messages.maps.form.lead}</p> : null}

        <TextField
          id={nameId}
          label={messages.maps.form.nameLabel}
          placeholder={messages.maps.form.namePlaceholder}
          value={values.name}
          onChange={(event) => {
            setValue('name', event.target.value);
          }}
          autoFocusOnOpen
          maxLength={MAP_NAME_MAX_LENGTH}
          required
          error={errors.name}
        />

        {mode === 'create' ? (
          <RadioGroup
            legend={messages.maps.form.typeLegend}
            hint={messages.maps.form.typeHint}
          >
            <Radio
              label={messages.maps.form.typeVector}
              description={messages.maps.form.typeVectorDescription}
              value="3"
              checked={values.documentVersion === 3}
              onChange={() => {
                setValues((current) => ({
                  ...current,
                  documentVersion: 3,
                }));
              }}
            />
            <Radio
              label={messages.maps.form.typeRaster}
              description={messages.maps.form.typeRasterDescription(
                `${formats.formatNumber(
                  MAP_DOCUMENT_V4_CANVAS_PRESET.width,
                )} × ${formats.formatNumber(
                  MAP_DOCUMENT_V4_CANVAS_PRESET.height,
                )}`,
              )}
              value="4"
              checked={values.documentVersion === 4}
              onChange={() => {
                setValues((current) => ({
                  ...current,
                  documentVersion: 4,
                }));
              }}
            />
          </RadioGroup>
        ) : null}

        <div className="wc-map-form__description">
          <TextAreaField
            label={messages.maps.form.descriptionLabel}
            placeholder={messages.maps.form.descriptionPlaceholder}
            hint={messages.maps.form.descriptionHint}
            value={values.description}
            onChange={(event) => {
              setValue('description', event.target.value);
            }}
            rows={5}
            maxLength={MAP_DESCRIPTION_MAX_LENGTH}
            error={errors.description}
          />
          <p className="wc-map-form__counter">
            {messages.maps.form.counter(descriptionCount, descriptionMax)}
          </p>
        </div>

        {errors.form !== undefined ? (
          <p
            className="wc-form__error"
            role="alert"
            tabIndex={-1}
            ref={formErrorRef}
          >
            {errors.form}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
