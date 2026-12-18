import { describe, expect, it } from 'vitest';

import { createI18n, type I18n } from '@/renderer/i18n/create';
import {
  CATALOGS,
  getCatalog,
  isLocale,
  resolveLocale,
  type MessageCatalog,
} from '@/renderer/messages';
import { es } from '@/renderer/messages/es';
import {
  collectMessagePaths,
  createTranslator,
} from '@/renderer/messages/translator';

function readPath(catalog: object, path: string): unknown {
  return path.split('.').reduce<unknown>((node, segment) => {
    if (typeof node !== 'object' || node === null) {
      return undefined;
    }

    return (node as Record<string, unknown>)[segment];
  }, catalog);
}

describe('catálogo de mensajes', () => {
  it('todas las hojas contienen texto no vacío y las funciones devuelven texto', () => {
    const paths = collectMessagePaths(es);

    expect(paths.length).toBeGreaterThan(100);
    expect(new Set(paths).size).toBe(paths.length);

    for (const path of paths) {
      const value = readPath(es, path);

      if (typeof value === 'function') {
        const message = (value as (...args: string[]) => string)(
          ...Array.from({ length: value.length }, () => 'ejemplo'),
        );

        expect(message.trim(), path).not.toBe('');
        continue;
      }

      expect(typeof value, path).toBe('string');
      expect((value as string).trim(), path).not.toBe('');
    }
  });

  it('el traductor resuelve claves anidadas y parámetros tipados', () => {
    const t = createTranslator(es);

    expect(t('shell.views.worlds')).toBe('Mundos');
    expect(t('shell.searchTrigger')).toBe('Buscar');
    expect(t('updates.percentValue', '42 %')).toBe('42 %');
  });

  it('una clave ausente falla en typecheck y en tiempo de ejecución', () => {
    const t = createTranslator(es);

    expect(() => {
      // @ts-expect-error la clave no existe en el catálogo
      t('shell.noExiste');
    }).toThrow(/Mensaje ausente/);
  });

  it('un catálogo traducido funciona sin cambiar el traductor', () => {
    const english = {
      ...es,
      shell: {
        ...es.shell,
        views: {
          search: 'Search',
          worlds: 'Worlds',
          world: 'World',
          entities: 'Entries',
          entity: 'Entry',
          maps: 'Maps',
          map: 'Map',
          graph: 'Graph',
          writing: 'Writing',
          'writing-chapter': 'Chapter',
          trash: 'Trash',
          samples: 'Samples',
          settings: 'Settings',
        },
      },
    } satisfies MessageCatalog;
    const t = createTranslator(english);

    expect(t('shell.views.worlds')).toBe('Worlds');
    expect(t('shell.views.samples')).toBe('Samples');
    expect(t('worlds.list.retry')).toBe(es.worlds.list.retry);
  });

  it('resuelve el locale del perfil y cae al idioma de reserva', () => {
    expect(isLocale('es')).toBe(true);
    expect(isLocale('en')).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(resolveLocale('es')).toBe('es');
    expect(resolveLocale('fr')).toBe('es');
    expect(resolveLocale(undefined)).toBe('es');
    expect(getCatalog('es')).toBe(CATALOGS.es);

    const i18n = createI18n('fr');
    expect(i18n.locale).toBe('es');
    expect(i18n.messages.shell.brandName).toBe('World Craft');
    expect(i18n.t('shell.views.worlds')).toBe('Mundos');
  });

  it('mantiene las acciones de transferencia y sus avisos concordantes', () => {
    expect(es.transfer.actions.export).toBe('Exportar mundo…');
    expect(es.transfer.actions.import).toBe('Importar mundo…');
    expect(es.transfer.summary.warnings['unknown-version-origin'].one).toBe(
      'Se ha normalizado el origen de {count} versión de ficha porque no se pudo identificar.',
    );
    expect(es.transfer.summary.warnings['unknown-version-origin'].other).toBe(
      'Se ha normalizado el origen de {count} versiones de ficha porque no se pudo identificar.',
    );
  });

  it('expone las claves del prompt de dibujo de la ficha (#303)', () => {
    const detail = es.entities.detail;

    expect(detail.generateImagePrompt.trim()).not.toBe('');
    expect(detail.imagePromptTitle.trim()).not.toBe('');
    expect(detail.imagePromptLabel.trim()).not.toBe('');
    expect(detail.imagePromptCopy.trim()).not.toBe('');
    expect(detail.imagePromptCopied.trim()).not.toBe('');
    expect(detail.imagePromptCopyError.trim()).not.toBe('');
    // La validación automática de hojas de arriba ya exige texto no vacío y
    // funciones con texto; estos asserts fijan además que las 6 claves
    // nuevas existen con ese contenido.
    expect(detail.generateImagePrompt).toBe('Generar prompt de dibujo');
    expect(detail.imagePromptTitle).toBe('Prompt de dibujo');
    expect(detail.imagePromptLabel).toBe('Prompt de dibujo');
    expect(detail.imagePromptCopy).toBe('Copiar');
    expect(detail.imagePromptCopied).toBe('Prompt copiado al portapapeles.');
    expect(detail.imagePromptCopyError).toBe(
      'No se pudo copiar automáticamente. El texto está seleccionado: cópialo manualmente con Ctrl+C.',
    );
  });

  it('expone las claves de confirmación al quitar un recurso (#313)', () => {
    const detail = es.entities.detail;

    expect(detail.removeTitle('Retrato')).toBe('Quitar «Retrato»');
    expect(detail.removeBody).toBe(
      'La imagen dejará de aparecer en la galería de la ficha.',
    );
    expect(detail.removeCoverWarning).toBe(
      'Es la portada actual: también se quitará de la portada.',
    );
    expect(detail.removeSubmit).toBe('Quitar imagen');
    expect(detail.removeCancel).toBe('Cancelar');
  });

  it('expone las claves de sección de campo de tipo (#310)', () => {
    const types = es.entities.types;

    expect(types.fieldSection).toBe('Sección');
    expect(types.fieldSectionHint).toBe(
      'Opcional. Vacío: grupo general. Escribe una nueva o elige una ya usada.',
    );
    expect(types.fieldSectionTooLong('80')).toBe(
      'La sección no puede superar los 80 caracteres.',
    );
    // El mensaje es parametrizado: el máximo no está fijo en el texto.
    expect(types.fieldSectionTooLong('42')).toBe(
      'La sección no puede superar los 42 caracteres.',
    );
  });

  it('expone las claves de pantalla completa del grafo (#338)', () => {
    const fullscreen = es.graph.fullscreen;

    expect(fullscreen.enter).toBe('Pantalla completa');
    expect(fullscreen.exit).toBe('Salir de pantalla completa');
    expect(fullscreen.activating.trim()).not.toBe('');
    expect(fullscreen.entered.trim()).not.toBe('');
    expect(fullscreen.exited.trim()).not.toBe('');
    // El texto de reserva explica la indisponibilidad: el grafo nunca activa
    // el modo ventana, solo la pantalla completa real.
    expect(fullscreen.windowFallback).toBe(
      'La pantalla completa real no está disponible en este entorno.',
    );
  });

  it('expone las etiquetas de las subsecciones de escritura (#365)', () => {
    expect(es.writing.subviews.manuscript).toBe('Libro / Manuscrito');
    expect(es.writing.subviews.ideas).toBe('Ideas');
  });

  it('expone un objeto I18n completo para componentes y módulos puros', () => {
    const i18n: I18n = createI18n('es');

    expect(i18n.formats.locale).toBe('es');
    expect(i18n.formats.intlLocale).toBe('es-ES');
    expect(i18n.t('components.toast.dismiss')).toBe('Cerrar aviso');
  });
});
