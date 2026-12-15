import type {
  UiPreferences,
  UiPreferencesPatch,
} from '../../shared/contracts/preferences';
import { useMessages } from '../i18n/provider';
import { IconButton } from '../components/icon-button';
import { AppearanceSettings } from '../components/settings/appearance-settings';
import { DataSettings } from '../components/settings/data-settings';
import { LanguageSettings } from '../components/settings/language-settings';
import { ResetPreferencesSettings } from '../components/settings/reset-preferences-settings';
import { SettingsAnnouncerProvider } from '../components/settings/settings-announcer';
import { ShortcutsSettings } from '../components/settings/shortcuts-settings';
import { UpdatesSettings } from '../components/settings/updates-settings';
import type { ToastTone } from '../components/toast';

export interface SettingsPageProps {
  readonly preferences: UiPreferences;
  readonly onUpdate: (patch: UiPreferencesPatch) => void;
  readonly onReset: () => void;
  /** Vuelve a la pantalla desde la que se abrió Ajustes. */
  readonly onBack: () => void;
  readonly onNotify?: ((tone: ToastTone, message: string) => void) | undefined;
}

/** Icono decorativo de Atrás: cheurón a la izquierda. */
function BackIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 5l-5 5 5 5" />
    </svg>
  );
}

/**
 * Página de Ajustes de escritorio.
 *
 * Es una página editorial de una columna con el orden acordado: Apariencia,
 * Idioma, Atajos, Actualizaciones, Datos y Restablecer preferencias. Los
 * cambios de apariencia se aplican al momento y la sección de Datos es la UI
 * real de #79 (resumen, carpetas, uso, exportación, huérfanos y borrado).
 *
 * La cabecera propia repite el título de la vista junto a Atrás (#281): el
 * shell mantiene su encabezado global y este botón devuelve a la ubicación
 * exacta que se estaba viendo antes de abrir Ajustes.
 */
export function SettingsPage({
  preferences,
  onUpdate,
  onReset,
  onBack,
  onNotify,
}: SettingsPageProps) {
  const messages = useMessages();

  return (
    <SettingsAnnouncerProvider>
      <div className="wc-page wc-page--settings">
        <header className="wc-page__header">
          <div className="wc-row">
            <IconButton
              label={messages.shell.tabs.back}
              icon={<BackIcon />}
              onClick={onBack}
            />
            <h2 className="wc-page__title">{messages.shell.views.settings}</h2>
          </div>
        </header>
        <p className="wc-page__lead">{messages.settings.lead}</p>
        <AppearanceSettings preferences={preferences} onUpdate={onUpdate} />
        <LanguageSettings />
        <ShortcutsSettings />
        <UpdatesSettings />
        <DataSettings onNotify={onNotify} />
        <ResetPreferencesSettings onReset={onReset} />
      </div>
    </SettingsAnnouncerProvider>
  );
}
