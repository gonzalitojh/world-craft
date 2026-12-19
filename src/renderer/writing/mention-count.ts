/**
 * Recuento de menciones internas de un capítulo.
 *
 * Recorre el documento enriquecido y cuenta los enlaces `wc-entity` como
 * menciones: el total incluye repeticiones, `unique` son las fichas distintas
 * y `invalid` los enlaces cuyo destino no es un identificador de ficha válido.
 * Es un módulo puro: no consulta el catálogo de fichas ni IPC, así que un id
 * bien formado que apunte a una ficha borrada no se distingue aquí.
 */
import {
  ENTITY_LINK_PREFIX,
  type EntityRichTextDocument,
  type EntityRichTextNode,
} from '../../shared/contracts/entities';
import { UUID_V7_PATTERN } from '../../shared/entities/uuid';

/** Resumen de menciones de un documento enriquecido. */
export interface MentionCount {
  /** Enlaces internos encontrados, contando repeticiones. */
  readonly total: number;
  /** Fichas distintas referenciadas por enlaces válidos. */
  readonly unique: number;
  /** Enlaces internos cuyo destino no es un id de ficha válido. */
  readonly invalid: number;
}

/** Resumen vacío: un documento sin menciones no pinta indicador. */
const EMPTY_MENTION_COUNT: MentionCount = {
  total: 0,
  unique: 0,
  invalid: 0,
};

/** `href` interno de un nodo de texto, o `null` si no es una mención. */
function mentionHrefOf(node: EntityRichTextNode): string | null {
  if (node.type !== 'text' || node.marks === undefined) {
    return null;
  }

  for (const mark of node.marks) {
    const href = mark.attrs?.href;

    if (
      mark.type === 'link' &&
      typeof href === 'string' &&
      href.startsWith(ENTITY_LINK_PREFIX)
    ) {
      return href;
    }
  }

  return null;
}

/** Id de ficha de un `href` interno, o `null` si no es un UUID v7. */
function entityIdFromHref(href: string): string | null {
  const entityId = href.slice(ENTITY_LINK_PREFIX.length);

  return UUID_V7_PATTERN.test(entityId) ? entityId : null;
}

/**
 * Cuenta las menciones internas de un documento.
 *
 * Los nodos de texto contiguos con el mismo enlace son una sola mención
 * partida por otras marcas: se cuentan juntos. Un enlace con el prefijo interno
 * pero sin un id de ficha válido suma al total y a `invalid`, nunca a `unique`.
 */
export function countMentions(
  document: EntityRichTextDocument | null | undefined,
): MentionCount {
  if (document === null || document === undefined) {
    return EMPTY_MENTION_COUNT;
  }

  const entities = new Set<string>();
  let total = 0;
  let invalid = 0;

  const visit = (nodes: readonly EntityRichTextNode[]): void => {
    let previousHref: string | null = null;

    for (const node of nodes) {
      const href = mentionHrefOf(node);

      if (href !== null && href !== previousHref) {
        total += 1;

        const entityId = entityIdFromHref(href);

        if (entityId === null) {
          invalid += 1;
        } else {
          entities.add(entityId);
        }
      }

      previousHref = href;

      if (node.content !== undefined) {
        visit(node.content);
      }
    }
  };

  visit(document.content ?? []);

  return { total, unique: entities.size, invalid };
}
