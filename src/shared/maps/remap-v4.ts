/**
 * Remapeo de IDs de un documento de mapa v4.
 *
 * Se usa al duplicar un mapa: las operaciones no conservan sus IDs originales,
 * de modo que dos copias nunca colisionan. El canvas, las seis capas canónicas,
 * su orden, las semillas, los colores, los textos, el halo y los puntos se
 * conservan intactos. El documento de entrada no se muta y el resultado se
 * valida con el esquema v4 antes de devolverlo.
 */
import {
  mapDocumentV4Schema,
  type MapDocumentV4,
  type MapV4Operation,
} from './document-v4';

/** Resultado de un remapeo v4. */
export interface RemapMapDocumentV4Result {
  readonly document: MapDocumentV4;
  readonly operationIds: ReadonlyMap<string, string>;
}

/**
 * Remapea los IDs de las operaciones con el generador inyectado.
 *
 * El generador debe producir IDs únicos y válidos; si no, la validación final
 * falla y el llamador no debe persistir el resultado.
 */
export function remapMapDocumentV4(
  document: MapDocumentV4,
  generateId: () => string,
): RemapMapDocumentV4Result {
  const operationIds = new Map<string, string>();

  const operations: MapV4Operation[] = document.operations.map((operation) => {
    const id = generateId();
    operationIds.set(operation.id, id);

    return { ...operation, id };
  });

  const remapped = mapDocumentV4Schema.parse({
    ...document,
    operations,
  });

  return { document: remapped, operationIds };
}
