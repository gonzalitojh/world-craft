/**
 * Construcción pura del prompt de imagen de una ficha.
 *
 * A partir de los datos visibles de la ficha compone un texto breve y
 * estructurado en español (`Sujeto`, `Atributos`, `Ambiente` y `Estilo`) para
 * pasarlo a un generador de imágenes. Es una función pura y determinista: no
 * lee relojes, no usa el locale del equipo y no toca ningún identificador
 * interno, ruta ni HTML; los valores de referencia solo aparecen si quien
 * llama ya los ha resuelto a un nombre legible.
 *
 * Decisiones donde la especificación dejaba margen:
 *
 * - Sin plantilla de campos, las entradas sin tipo se recorren en su orden
 *   de claves. Un valor con aspecto de identificador se resuelve con
 *   `referenceNames` si es posible y, si no, se omite entero.
 * - Una fecha con forma `AAAA-MM-DD` pero con mes o día fuera de rango se
 *   omite; cualquier otro texto de un campo de fecha se conserva limpio. Las
 *   fechas válidas se reordenan a `DD/MM/YYYY` sin construir ningún `Date`.
 */
import {
  ENTITY_ALIASES_MAX,
  ENTITY_TAGS_MAX,
  type EntityDetail,
} from '../contracts/entities';
import type {
  EntityFieldDefinition,
  EntityTypeSummary,
} from '../contracts/entity-types';
import { extractEntityDescriptionText } from './description';

/** Datos visibles de una ficha y su tipo necesarios para componer el prompt. */
export interface BuildImagePromptInput {
  readonly entity: Pick<
    EntityDetail,
    | 'name'
    | 'typeName'
    | 'summary'
    | 'description'
    | 'aliases'
    | 'tags'
    | 'attributes'
  >;
  readonly entityType?: Pick<EntityTypeSummary, 'name' | 'fields'> | null;
  readonly fieldValues?: Readonly<Record<string, string | number>>;
  readonly referenceNames?: ReadonlyMap<string, string>;
  readonly maxLength?: number;
}

/** Longitud máxima del prompt de imagen cuando no se pide otra. */
export const MAX_IMAGE_PROMPT_LENGTH = 1200;

const MIN_IMAGE_PROMPT_LENGTH = 200;
const IMAGE_STYLE_SECTION =
  'Estilo: ilustración detallada y coherente, ambiente acorde a la descripción, sin texto ni marcas de agua';
const AMBIENTE_PREFIX = 'Ambiente: ';
const UUID_LIKE_PATTERN = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i;
const LONG_HEX_TOKEN_PATTERN = /^[0-9a-f]{16,}$/i;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Compone el prompt de imagen de una ficha.
 *
 * Las secciones van una por línea, en orden `Sujeto`, `Atributos`,
 * `Ambiente`, `Estilo`; se omiten las vacías salvo `Sujeto` y `Estilo`, que
 * siempre aparecen. La longitud nunca supera `maxLength` (acotado entre 200 y
 * {@link MAX_IMAGE_PROMPT_LENGTH}): primero se recorta la descripción de
 * `Ambiente` —con una elipsis al final si se corta— y solo si aún no cabe se
 * aplica un recorte final del conjunto.
 */
export function buildImagePrompt(input: BuildImagePromptInput): string {
  const maxLength = normalizeMaxLength(input.maxLength);
  const entity = input.entity;
  const aliases = cleanAndDedupe(entity?.aliases ?? [], ENTITY_ALIASES_MAX);
  const subjectLine = buildSubjectSection(entity, input.entityType, aliases);
  const attributesLine = buildAttributesSection(input, aliases);
  const description = entity?.description ?? null;
  const ambienteText =
    description === null
      ? ''
      : cleanText(extractEntityDescriptionText(description));

  const build = (ambiente: string): string =>
    [
      subjectLine,
      attributesLine,
      ambiente.length > 0 ? `${AMBIENTE_PREFIX}${ambiente}` : '',
      IMAGE_STYLE_SECTION,
    ]
      .filter((section) => section.length > 0)
      .join('\n');

  let prompt = build(ambienteText);

  if (prompt.length <= maxLength) {
    return prompt;
  }

  if (ambienteText.length > 0) {
    // El ambiente es lo primero que se recorta: se deja hueco solo para el
    // resto de secciones, el salto de línea y el prefijo `Ambiente: `.
    const withoutAmbiente = build('').length;
    const allowed = maxLength - withoutAmbiente - 1 - AMBIENTE_PREFIX.length;
    let truncatedAmbiente = '';

    if (allowed === 1) {
      truncatedAmbiente = '…';
    } else if (allowed > 1) {
      truncatedAmbiente = `${sliceByCodeUnits(ambienteText, allowed - 1).trimEnd()}…`;
    }

    prompt = build(truncatedAmbiente);

    if (prompt.length <= maxLength) {
      return prompt;
    }
  }

  return sliceByCodeUnits(prompt, maxLength).trimEnd();
}

function buildSubjectSection(
  entity: BuildImagePromptInput['entity'] | null | undefined,
  entityType: BuildImagePromptInput['entityType'],
  aliases: readonly string[],
): string {
  const name = cleanText(entity?.name);
  const typeName = cleanText(entity?.typeName) || cleanText(entityType?.name);
  let subject: string;

  if (name.length > 0 && typeName.length > 0) {
    subject = `${name} (${typeName})`;
  } else if (name.length > 0) {
    subject = name;
  } else if (typeName.length > 0) {
    subject = typeName;
  } else {
    subject = 'entidad';
  }

  if (aliases.length > 0) {
    subject = `${subject}, también conocido como: ${aliases.join(', ')}`;
  }

  return `Sujeto: ${subject}`;
}

function buildAttributesSection(
  input: BuildImagePromptInput,
  aliases: readonly string[],
): string {
  const entity = input.entity;
  const values = input.fieldValues ?? entity?.attributes ?? {};
  const parts: string[] = [];

  const summary = cleanText(entity?.summary);

  if (summary.length > 0) {
    parts.push(summary);
  }

  const fieldsPart = buildFieldsPart(input, values);

  if (fieldsPart.length > 0) {
    parts.push(fieldsPart);
  }

  const aliasKeys = new Set(aliases.map((alias) => alias.toLowerCase()));
  const tags = cleanAndDedupe(
    (entity?.tags ?? []).map((tag) => tag?.name),
    ENTITY_TAGS_MAX,
    aliasKeys,
  );

  if (tags.length > 0) {
    parts.push(`etiquetas: ${tags.join(', ')}`);
  }

  return parts.length > 0 ? `Atributos: ${parts.join('; ')}` : '';
}

function buildFieldsPart(
  input: BuildImagePromptInput,
  values: Readonly<Record<string, string | number>>,
): string {
  const fields = input.entityType?.fields;

  if (fields !== undefined && fields.length > 0) {
    const entries: string[] = [];

    for (const field of fields) {
      const label = cleanText(field.label) || cleanText(field.key);
      const formatted = formatFieldValue(
        field,
        values[field.key],
        input.referenceNames,
      );

      if (label.length === 0 || formatted.length === 0) {
        continue;
      }

      entries.push(`${label}: ${formatted}`);
    }

    return entries.join('; ');
  }

  const entries: string[] = [];
  const keys = Object.keys(values);

  for (const key of keys) {
    const label = cleanText(key);

    if (label.length === 0) {
      continue;
    }

    const formatted = formatFallbackValue(values[key], input.referenceNames);

    if (formatted.length === 0) {
      continue;
    }

    entries.push(`${label}: ${formatted}`);
  }

  return entries.join('; ');
}

function formatFieldValue(
  field: EntityFieldDefinition,
  value: unknown,
  referenceNames: ReadonlyMap<string, string> | undefined,
): string {
  if (value === undefined || value === null) {
    return '';
  }

  if (typeof value === 'string' && value.trim().length === 0) {
    return '';
  }

  if (field.type === 'reference') {
    return resolveReferenceName(value, referenceNames);
  }

  if (field.type === 'select') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return '';
    }

    const raw = String(value);
    const label = field.options.find((option) => option.value === raw)?.label;

    return cleanText(label ?? raw);
  }

  if (typeof value === 'number' || field.type === 'number') {
    return formatNumberValue(value);
  }

  if (field.type === 'date' && typeof value === 'string') {
    return formatDateValue(value);
  }

  return typeof value === 'string' ? cleanText(value) : '';
}

function formatFallbackValue(
  value: unknown,
  referenceNames: ReadonlyMap<string, string> | undefined,
): string {
  if (value === undefined || value === null) {
    return '';
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  if (typeof value !== 'string') {
    return '';
  }

  if (isIdLikeValue(value)) {
    return resolveReferenceName(value, referenceNames);
  }

  return cleanText(value);
}

function resolveReferenceName(
  value: unknown,
  referenceNames: ReadonlyMap<string, string> | undefined,
): string {
  if (value === undefined || value === null || referenceNames === undefined) {
    return '';
  }

  const key = typeof value === 'string' ? value.trim() : String(value);

  return cleanText(referenceNames.get(key));
}

function formatNumberValue(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  // Valor no numérico en un campo numérico: solo pasa si es una cadena
  // numérica finita, y se conserva tal como estaba escrita.
  const text = cleanText(value);

  if (text.length === 0 || !Number.isFinite(Number(text))) {
    return '';
  }

  return text;
}

function formatDateValue(value: string): string {
  const match = ISO_DATE_PATTERN.exec(value.trim());

  if (match === null) {
    return cleanText(value);
  }

  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }

  return `${match[3]}/${match[2]}/${match[1]}`;
}

function isIdLikeValue(value: string): boolean {
  const text = value.trim();

  return UUID_LIKE_PATTERN.test(text) || LONG_HEX_TOKEN_PATTERN.test(text);
}

/**
 * Limpia un texto plano para el prompt.
 *
 * Solo acepta cadenas; elimina etiquetas HTML, URLs y referencias internas,
 * colapsa cualquier espacio (incluidos saltos de línea) a uno solo y recorta
 * los extremos. No toca acentos, puntuación ni otros caracteres legítimos.
 */
function cleanText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }

  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/wc-entity:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAndDedupe(
  values: readonly unknown[],
  max: number,
  excludeLower?: ReadonlySet<string>,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    const cleaned = cleanText(value);
    const key = cleaned.toLowerCase();

    if (cleaned.length === 0 || seen.has(key) || excludeLower?.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(cleaned);

    if (result.length >= max) {
      break;
    }
  }

  return result;
}

function normalizeMaxLength(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MAX_IMAGE_PROMPT_LENGTH;
  }

  return Math.min(
    MAX_IMAGE_PROMPT_LENGTH,
    Math.max(MIN_IMAGE_PROMPT_LENGTH, Math.trunc(value)),
  );
}

/**
 * Corta un texto a un máximo de unidades UTF-16 sin partir un par sustituto.
 *
 * Si el corte deja un high surrogate al final (su low surrogate queda fuera,
 * p. ej. al partir un emoji), se retrocede una unidad para no emitir un
 * surrogate huérfano.
 */
function sliceByCodeUnits(text: string, maxUnits: number): string {
  if (text.length <= maxUnits) {
    return text;
  }

  if (maxUnits <= 0) {
    return '';
  }

  const cut = text.slice(0, maxUnits);
  const lastUnit = cut.charCodeAt(cut.length - 1);
  // 0xD800–0xDBFF: high surrogate cuyo par sustituto quedó fuera del corte.
  const endsWithHighSurrogate = lastUnit >= 0xd800 && lastUnit <= 0xdbff;

  return endsWithHighSurrogate ? cut.slice(0, -1) : cut;
}
