/**
 * Léxico del mundo aplicado al corrector ortográfico de la sesión.
 *
 * El corrector de Electron revisa palabra a palabra contra el diccionario
 * personalizado de la sesión, que es único: aquí se traducen los términos del
 * mundo a palabras normalizadas y se guarda el diff entre lo aplicado y lo
 * deseado para no repetir llamadas. Si el corrector falla a medias, las
 * palabras en estado incierto se recuerdan para reconciliar la sesión en la
 * siguiente aplicación. Hoy todos los idiomas configurados comparten los mismos
 * términos; el mapa por idioma deja sitio a filtrarlos por idioma en el futuro.
 */
import type { Session } from 'electron';

import { SPELLCHECK_LANGUAGES } from '../security/session';

/** Léxico de un mundo aplicado al corrector de la sesión. */
export interface WorldLexicon {
  /** Aplica los términos del mundo indicado; retira los del anterior. */
  apply(worldId: string, terms: readonly string[]): void;
}

/** Separador entre palabras: todo lo que no sea letra, marca, apóstrofo o guion. */
const WORD_SEPARATOR = /[^\p{L}\p{M}'’-]+/u;

/** Apóstrofos y guiones que sobran en los extremos de cada trozo. */
const EDGE_PUNCTUATION = /^['’-]+|['’-]+$/g;

/** Una palabra del corrector necesita al menos una letra. */
const LETTER = /\p{L}/u;

/**
 * Traduce los términos del léxico a las palabras que revisa el corrector.
 *
 * Cada término pasa a NFC y minúsculas (el diccionario de Chromium no distingue
 * mayúsculas) y se parte por todo lo que no sea letra, marca, apóstrofo o
 * guion: un término compuesto como "Mara del Norte" aporta cada palabra por
 * separado porque el corrector revisa palabra a palabra. Se recortan los
 * apóstrofos y guiones de los extremos y se descartan los trozos vacíos o sin
 * letras (números, signos). El `Set` deduplica repeticiones y variantes de
 * capitalización.
 */
function normalizeTerms(terms: readonly string[]): Set<string> {
  const words = new Set<string>();

  for (const term of terms) {
    const chunks = term.normalize('NFC').toLowerCase().split(WORD_SEPARATOR);

    for (const chunk of chunks) {
      const word = chunk.replace(EDGE_PUNCTUATION, '');

      if (LETTER.test(word)) {
        words.add(word);
      }
    }
  }

  return words;
}

/** Indica si dos conjuntos de palabras coinciden. */
function sameTerms(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): boolean {
  if (left.size !== right.size) {
    return false;
  }

  for (const term of left) {
    if (!right.has(term)) {
      return false;
    }
  }

  return true;
}

/** Une varios conjuntos de palabras en uno nuevo. */
function unionOf(sets: Iterable<Iterable<string>>): Set<string> {
  const words = new Set<string>();

  for (const set of sets) {
    for (const word of set) {
      words.add(word);
    }
  }

  return words;
}

/**
 * Crea el léxico del mundo ligado a una sesión de Electron.
 *
 * `languages` son los idiomas del corrector; por defecto, los admitidos por la
 * aplicación. Como el diccionario personalizado es único por sesión, el diff se
 * calcula sobre la unión de todos los idiomas para no llamar dos veces por la
 * misma palabra.
 */
export function createWorldLexicon(
  ses: Session,
  languages: readonly string[] = SPELLCHECK_LANGUAGES,
): WorldLexicon {
  const dictionaries = new Map<string, Set<string>>();
  /**
   * Palabras que pudieron quedar en la sesión tras un fallo del corrector. Con
   * valor no nulo, el estado de la sesión es incierto: se retiran las que
   * sobren y se reañaden todas las deseadas (añadir es idempotente).
   */
  let staleWords: ReadonlySet<string> | null = null;
  let lastWorldId: string | null = null;
  let lastTerms: ReadonlySet<string> | null = null;

  return {
    apply(worldId, terms) {
      let normalized: Set<string> | null = null;

      try {
        normalized = normalizeTerms(terms);

        // Repetir el mismo mundo con el mismo léxico (cada `getChapter`) no
        // vuelve a tocar la sesión, salvo que un fallo previo deje palabras en
        // estado incierto.
        if (
          staleWords === null &&
          worldId === lastWorldId &&
          lastTerms !== null &&
          sameTerms(normalized, lastTerms)
        ) {
          return;
        }

        const applied = unionOf(dictionaries.values());
        // La sesión puede conservar palabras de un fallo anterior: entran en
        // el diff como conocidas para retirarlas si ya no se desean.
        const known = new Set(applied);

        if (staleWords !== null) {
          for (const word of staleWords) {
            known.add(word);
          }
        }

        for (const word of known) {
          if (!normalized.has(word)) {
            ses.removeWordFromSpellCheckerDictionary(word);
          }
        }

        for (const word of normalized) {
          if (staleWords !== null || !applied.has(word)) {
            ses.addWordToSpellCheckerDictionary(word);
          }
        }

        // Solo un ciclo completo actualiza el estado: tras un fallo, las
        // palabras inciertas se reconcilian en la siguiente aplicación.
        for (const language of languages) {
          dictionaries.set(language, new Set(normalized));
        }

        staleWords = null;
        lastWorldId = worldId;
        lastTerms = normalized;
      } catch {
        // El corrector puede estar desactivado o no estar disponible: la
        // escritura sigue funcionando y no se exponen datos de sesión ni mundo.
        // Se recuerdan todas las palabras que pudieron quedar en la sesión.
        const uncertain = unionOf(dictionaries.values());

        if (staleWords !== null) {
          for (const word of staleWords) {
            uncertain.add(word);
          }
        }

        if (normalized !== null) {
          for (const word of normalized) {
            uncertain.add(word);
          }
        }

        staleWords = uncertain;
        lastWorldId = null;
        lastTerms = null;

        console.error(
          'No se pudo aplicar el léxico del mundo al corrector ortográfico.',
        );
      }
    },
  };
}
