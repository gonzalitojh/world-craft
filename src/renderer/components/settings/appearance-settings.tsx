import { useState, type ReactNode } from 'react';

import type {
  UiPreferences,
  UiPreferencesPatch,
} from '../../../shared/contracts/preferences';
import { useMessages } from '../../i18n/provider';
import { cx } from '../../lib/class-names';
import { Button } from '../button';
import { RadioGroup } from '../radio';
import { SettingsSection } from './settings-section';
import { useAnnounce } from './settings-announcer';

export interface AppearanceSettingsProps {
  readonly preferences: UiPreferences;
  readonly onUpdate: (patch: UiPreferencesPatch) => void;
}

// Los valores nativos de los radios no son texto visible: se referencian para
// que la guarda de i18n no los confunda con cadenas de interfaz.
const THEME_VALUES = { light: 'light', dark: 'dark' } as const;
const DENSITY_VALUES = {
  comfortable: 'comfortable',
  compact: 'compact',
} as const;
const FONT_SCALE_VALUES = {
  small: 'small',
  normal: 'normal',
  large: 'large',
} as const;

const THEME_GROUP = 'wc-settings-theme';
const DENSITY_GROUP = 'wc-settings-density';
const FONT_SCALE_GROUP = 'wc-settings-font-scale';

interface AppearanceOptionProps {
  readonly name: string;
  readonly value: string;
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: () => void;
  readonly children: ReactNode;
}

/**
 * Tarjeta seleccionable de una opción de apariencia.
 *
 * El radio nativo se estira sobre la tarjeta con opacidad cero: conserva la
 * semántica del grupo, las flechas del teclado y el foco. La tarjeta pinta el
 * estado con `:has(:checked)` y el anillo con `:has(:focus-visible)`; la
 * previsualización es decorativa y queda fuera del nombre accesible.
 */
function AppearanceOption({
  name,
  value,
  label,
  checked,
  onChange,
  children,
}: AppearanceOptionProps) {
  return (
    <label className="wc-settings__appearance-option">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="wc-settings__appearance-input"
      />
      <span className="wc-settings__appearance-preview" aria-hidden="true">
        {children}
      </span>
      <span className="wc-settings__appearance-caption">
        <span className="wc-settings__appearance-text">{label}</span>
        <span className="wc-settings__appearance-check" aria-hidden="true" />
      </span>
    </label>
  );
}

/**
 * Miniatura de ventana para el tema.
 *
 * Acota `data-theme` al bloque para que `tokens/semantic.css` resuelva las
 * superficies y el acento del tema previsualizado, no las del tema activo.
 */
function ThemePreview({ theme }: { readonly theme: 'light' | 'dark' }) {
  return (
    <span className="wc-settings__appearance-window" data-theme={theme}>
      <span className="wc-settings__appearance-window-bar" />
      <span className="wc-settings__appearance-window-body">
        <span className="wc-settings__appearance-window-side" />
        <span className="wc-settings__appearance-window-main" />
      </span>
    </span>
  );
}

/** Lista de líneas con la separación de cada densidad. */
function DensityPreview({
  density,
}: {
  readonly density: 'comfortable' | 'compact';
}) {
  return (
    <span
      className={cx(
        'wc-settings__appearance-density',
        density === 'comfortable'
          ? 'wc-settings__appearance-density--comfortable'
          : 'wc-settings__appearance-density--compact',
      )}
    >
      <span className="wc-settings__appearance-density-line" />
      <span className="wc-settings__appearance-density-line" />
      <span className="wc-settings__appearance-density-line" />
    </span>
  );
}

const FONT_SCALE_PREVIEW_CLASS = {
  small: 'wc-settings__appearance-type--small',
  normal: 'wc-settings__appearance-type--normal',
  large: 'wc-settings__appearance-type--large',
} as const;

/** Muestra «Aa» a la escala de cada tamaño de texto. */
function FontScalePreview({
  scale,
}: {
  readonly scale: 'small' | 'normal' | 'large';
}) {
  return (
    <span
      className={cx(
        'wc-settings__appearance-type',
        FONT_SCALE_PREVIEW_CLASS[scale],
      )}
    />
  );
}

/**
 * Apariencia: tema, densidad y tamaño de texto.
 *
 * Cada grupo es un `fieldset` con `legend`; los cambios se aplican al instante
 * a través del hook de preferencias. «Restablecer apariencia» usa `update` con
 * los valores por defecto, nunca `reset`, para no tocar el resto de ajustes.
 */
export function AppearanceSettings({
  preferences,
  onUpdate,
}: AppearanceSettingsProps) {
  const messages = useMessages();
  const announce = useAnnounce();
  const [resetMessage, setResetMessage] = useState('');

  return (
    <SettingsSection
      id="apariencia"
      title={messages.settings.appearance.title}
      lead={messages.settings.appearance.lead}
    >
      <div className="wc-settings__appearance-grid">
        <RadioGroup
          legend={messages.settings.appearance.theme.legend}
          name={THEME_GROUP}
          className="wc-settings__appearance-group"
        >
          <AppearanceOption
            name={THEME_GROUP}
            value={THEME_VALUES.light}
            label={messages.settings.appearance.theme.light}
            checked={preferences.theme === 'light'}
            onChange={() => {
              onUpdate({ theme: 'light' });
            }}
          >
            <ThemePreview theme="light" />
          </AppearanceOption>
          <AppearanceOption
            name={THEME_GROUP}
            value={THEME_VALUES.dark}
            label={messages.settings.appearance.theme.dark}
            checked={preferences.theme === 'dark'}
            onChange={() => {
              onUpdate({ theme: 'dark' });
            }}
          >
            <ThemePreview theme="dark" />
          </AppearanceOption>
        </RadioGroup>

        <RadioGroup
          legend={messages.settings.appearance.density.legend}
          name={DENSITY_GROUP}
          className="wc-settings__appearance-group"
        >
          <AppearanceOption
            name={DENSITY_GROUP}
            value={DENSITY_VALUES.comfortable}
            label={messages.settings.appearance.density.comfortable}
            checked={preferences.density === 'comfortable'}
            onChange={() => {
              onUpdate({ density: 'comfortable' });
            }}
          >
            <DensityPreview density="comfortable" />
          </AppearanceOption>
          <AppearanceOption
            name={DENSITY_GROUP}
            value={DENSITY_VALUES.compact}
            label={messages.settings.appearance.density.compact}
            checked={preferences.density === 'compact'}
            onChange={() => {
              onUpdate({ density: 'compact' });
            }}
          >
            <DensityPreview density="compact" />
          </AppearanceOption>
        </RadioGroup>

        <RadioGroup
          legend={messages.settings.appearance.fontScale.legend}
          name={FONT_SCALE_GROUP}
          className="wc-settings__appearance-group"
        >
          <AppearanceOption
            name={FONT_SCALE_GROUP}
            value={FONT_SCALE_VALUES.small}
            label={messages.settings.appearance.fontScale.small}
            checked={preferences.fontScale === 'small'}
            onChange={() => {
              onUpdate({ fontScale: 'small' });
            }}
          >
            <FontScalePreview scale="small" />
          </AppearanceOption>
          <AppearanceOption
            name={FONT_SCALE_GROUP}
            value={FONT_SCALE_VALUES.normal}
            label={messages.settings.appearance.fontScale.normal}
            checked={preferences.fontScale === 'normal'}
            onChange={() => {
              onUpdate({ fontScale: 'normal' });
            }}
          >
            <FontScalePreview scale="normal" />
          </AppearanceOption>
          <AppearanceOption
            name={FONT_SCALE_GROUP}
            value={FONT_SCALE_VALUES.large}
            label={messages.settings.appearance.fontScale.large}
            checked={preferences.fontScale === 'large'}
            onChange={() => {
              onUpdate({ fontScale: 'large' });
            }}
          >
            <FontScalePreview scale="large" />
          </AppearanceOption>
        </RadioGroup>
      </div>

      <footer className="wc-settings__footer">
        <Button
          variant="ghost"
          onClick={() => {
            onUpdate({
              theme: 'light',
              density: 'comfortable',
              fontScale: 'normal',
            });
            setResetMessage(messages.settings.appearance.resetDone);
            announce(messages.settings.appearance.resetDone);
          }}
        >
          {messages.settings.appearance.reset}
        </Button>
        <p className="wc-settings__hint">
          {messages.settings.appearance.resetHint}
        </p>
      </footer>
      <p className="wc-settings__status">{resetMessage}</p>
    </SettingsSection>
  );
}
