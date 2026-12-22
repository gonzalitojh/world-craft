import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';

import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_NAME_MAX_LENGTH,
  type MapCreateCanvasInput,
  type MapCreateInput,
  type MapDetail,
  type MapUpdateInput,
} from '../../../shared/contracts/maps';
import {
  MAP_DOCUMENT_V4_CANVAS_LIMITS,
  MAP_DOCUMENT_V4_CANVAS_PRESET,
  MAP_DOCUMENT_V4_CANVAS_PRESETS,
  MAP_DOCUMENT_V4_VERSION,
  findMapV4CanvasPreset,
  type MapV4BaseKind,
  type MapV4CanvasPresetId,
} from '../../../shared/maps/document-v4';
import { useI18n } from '../../i18n/provider';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { Radio, RadioGroup } from '../radio';
import { SelectField } from '../select-field';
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

/** Valor centinela del selector de lienzo para dimensiones propias. */
const CANVAS_CUSTOM_VALUE = 'custom' as const;

type CanvasChoice = MapV4CanvasPresetId | typeof CANVAS_CUSTOM_VALUE;

interface FormValues {
  readonly name: string;
  readonly description: string;
  readonly canvasChoice: CanvasChoice;
  readonly canvasWidth: string;
  readonly canvasHeight: string;
  readonly base: MapV4BaseKind;
}

interface FormErrors {
  name?: string;
  description?: string;
  width?: string;
  height?: string;
  form?: string;
}

function initialValues(map: MapDetail | null | undefined): FormValues {
  return {
    name: map?.name ?? '',
    description: map?.description ?? '',
    canvasChoice: MAP_DOCUMENT_V4_CANVAS_PRESET.id,
    canvasWidth: '',
    canvasHeight: '',
    base: 'land',
  };
}

/**
 * Lee una dimensión del lienzo escrita a mano.
 *
 * Solo acepta dígitos: vacío, signos, decimales, exponentes y texto se
 * rechazan igual que un entero fuera de los límites compartidos.
 */
function parseCanvasDimension(
  raw: string,
  min: number,
  max: number,
): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }

  const value = Number.parseInt(raw, 10);

  return value >= min && value <= max ? value : null;
}

/**
 * Traduce el lienzo elegido al payload de creación.
 *
 * Debe llamarse tras validar: en el modo personalizado asume que el ancho y el
 * alto ya son enteros dentro de los límites compartidos.
 */
function canvasInputOf(values: FormValues): MapCreateCanvasInput {
  if (values.canvasChoice !== CANVAS_CUSTOM_VALUE) {
    return { preset: values.canvasChoice };
  }

  return {
    width: Number.parseInt(values.canvasWidth, 10),
    height: Number.parseInt(values.canvasHeight, 10),
  };
}

/**
 * Diálogo de creación y edición de los metadatos de un mapa.
 *
 * La creación produce siempre un mapa raster (documento v4): se elige el
 * tamaño del lienzo y la base inicial, pero no el tipo ni el estilo. La captura
 * es una acción explícita del visor. La validación se ejecuta al enviar y el
 * nombre ocupado vuelve como error de campo.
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
  const widthId = useId();
  const heightId = useId();
  const formErrorRef = useRef<HTMLParagraphElement | null>(null);
  const [values, setValues] = useState<FormValues>(() => initialValues(map));
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    if (errors.form !== undefined) {
      formErrorRef.current?.focus();
    }
  }, [errors.form]);

  const setValue = (
    field: 'name' | 'description' | 'canvasWidth' | 'canvasHeight',
    value: string,
  ): void => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors({});
  };

  const handleCanvasChoice = (event: ChangeEvent<HTMLSelectElement>): void => {
    const choice = event.target.value as CanvasChoice;

    setValues((current) => {
      if (choice !== CANVAS_CUSTOM_VALUE) {
        return { ...current, canvasChoice: choice };
      }

      // Al pasar a dimensiones propias se parte del preset vigente, pero
      // nunca se pisan valores que el usuario ya haya escrito.
      const preset =
        findMapV4CanvasPreset(current.canvasChoice) ??
        MAP_DOCUMENT_V4_CANVAS_PRESET;

      return {
        ...current,
        canvasChoice: choice,
        canvasWidth:
          current.canvasWidth.length === 0
            ? String(preset.width)
            : current.canvasWidth,
        canvasHeight:
          current.canvasHeight.length === 0
            ? String(preset.height)
            : current.canvasHeight,
      };
    });
    setErrors({});
  };

  const handleBaseChange = (base: MapV4BaseKind): void => {
    setValues((current) => ({ ...current, base }));
  };

  /**
   * Formatea una medida en píxeles con separador de miles.
   *
   * El español no agrupa los números de cuatro cifras por defecto; aquí sí
   * interesa (2.048) para que las medidas se lean igual que el resto de cifras
   * del formulario.
   */
  const formatPixels = (value: number): string =>
    formats.formatNumber(value, { useGrouping: true });

  const dimensionHint = (min: number, max: number): string =>
    messages.maps.form.canvasDimensionHint(
      formatPixels(min),
      formatPixels(max),
    );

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

    if (mode === 'create' && values.canvasChoice === CANVAS_CUSTOM_VALUE) {
      const limits = MAP_DOCUMENT_V4_CANVAS_LIMITS;

      if (
        parseCanvasDimension(
          values.canvasWidth,
          limits.minWidth,
          limits.maxWidth,
        ) === null
      ) {
        nextErrors.width = messages.maps.form.canvasDimensionInvalid(
          formatPixels(limits.minWidth),
          formatPixels(limits.maxWidth),
        );
      }

      if (
        parseCanvasDimension(
          values.canvasHeight,
          limits.minHeight,
          limits.maxHeight,
        ) === null
      ) {
        nextErrors.height = messages.maps.form.canvasDimensionInvalid(
          formatPixels(limits.minHeight),
          formatPixels(limits.maxHeight),
        );
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);

      if (nextErrors.name !== undefined) {
        document.getElementById(nameId)?.focus();
      } else if (nextErrors.width !== undefined) {
        document.getElementById(widthId)?.focus();
      } else if (nextErrors.height !== undefined) {
        document.getElementById(heightId)?.focus();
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
            documentVersion: MAP_DOCUMENT_V4_VERSION,
            canvas: canvasInputOf(values),
            base: values.base,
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
  const canvasOptions = [
    ...MAP_DOCUMENT_V4_CANVAS_PRESETS.map((preset) => ({
      value: preset.id,
      label: messages.maps.form.canvasPresetLabel(
        formatPixels(preset.width),
        formatPixels(preset.height),
      ),
    })),
    { value: CANVAS_CUSTOM_VALUE, label: messages.maps.form.canvasCustom },
  ];
  const baseOptions: readonly {
    readonly value: MapV4BaseKind;
    readonly label: string;
    readonly description: string;
  }[] = [
    {
      value: 'land',
      label: messages.maps.form.baseLand,
      description: messages.maps.form.baseLandDescription,
    },
    {
      value: 'sea',
      label: messages.maps.form.baseSea,
      description: messages.maps.form.baseSeaDescription,
    },
  ];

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

        {mode === 'create' ? (
          <>
            <SelectField
              label={messages.maps.form.canvasLabel}
              hint={messages.maps.form.canvasHint}
              options={canvasOptions}
              value={values.canvasChoice}
              onChange={handleCanvasChoice}
            />

            {values.canvasChoice === CANVAS_CUSTOM_VALUE ? (
              <div className="wc-form-grid">
                <TextField
                  id={widthId}
                  label={messages.maps.form.widthLabel}
                  type="number"
                  value={values.canvasWidth}
                  onChange={(event) => {
                    setValue('canvasWidth', event.target.value);
                  }}
                  hint={dimensionHint(
                    MAP_DOCUMENT_V4_CANVAS_LIMITS.minWidth,
                    MAP_DOCUMENT_V4_CANVAS_LIMITS.maxWidth,
                  )}
                  error={errors.width}
                />
                <TextField
                  id={heightId}
                  label={messages.maps.form.heightLabel}
                  type="number"
                  value={values.canvasHeight}
                  onChange={(event) => {
                    setValue('canvasHeight', event.target.value);
                  }}
                  hint={dimensionHint(
                    MAP_DOCUMENT_V4_CANVAS_LIMITS.minHeight,
                    MAP_DOCUMENT_V4_CANVAS_LIMITS.maxHeight,
                  )}
                  error={errors.height}
                />
              </div>
            ) : null}

            <RadioGroup
              legend={messages.maps.form.baseLegend}
              hint={messages.maps.form.baseHint}
            >
              {baseOptions.map((option) => (
                <Radio
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  value={option.value}
                  checked={values.base === option.value}
                  onChange={() => {
                    handleBaseChange(option.value);
                  }}
                />
              ))}
            </RadioGroup>
          </>
        ) : null}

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
