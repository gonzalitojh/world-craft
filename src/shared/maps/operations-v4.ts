/**
 * Operaciones del documento de mapa v4.
 *
 * Módulo puro y autocontenido: no importa React, DOM, Canvas, WebGL, Electron
 * ni Node. Lo comparten el renderer (crear operaciones al dibujar), el proceso
 * principal (añadir y quitar sobre un documento ya guardado) y cualquier
 * consumidor que necesite construir o editar la lista de operaciones.
 *
 * Principios:
 * - La validación no se duplica aquí: cada función delega en
 *   `validateMapDocumentV4`, que aplica límites, capa compatible, esquema
 *   estricto, normalización y tamaño máximo de JSON.
 * - Nada muta sus entradas. Añadir y quitar devuelven documentos nuevos.
 * - Los IDs son opacos y los genera el llamador; la semilla se deriva siempre
 *   del ID con `hashMapString`, de modo que la misma operación pinta lo mismo
 *   en cualquier sesión y motor.
 */
import {
  createEmptyMapDocumentV4,
  validateMapDocumentV4,
  type MapDocumentV4,
  type MapDocumentV4Error,
  type MapDocumentV4Result,
  type MapV4BrushOperation,
  type MapV4LabelOperation,
  type MapV4Operation,
  type MapV4PathOperation,
  type MapV4StampOperation,
} from './document-v4';
import { hashMapString } from './deterministic';

/**
 * Operación lista para crear: todo lo que define su forma salvo `id` y `seed`.
 *
 * El llamador aporta la geometría y el estilo; `createMapV4Operation` inyecta
 * el identificador y la semilla determinista.
 */
export type MapV4OperationInput =
  | Omit<MapV4BrushOperation, 'id' | 'seed'>
  | Omit<MapV4StampOperation, 'id' | 'seed'>
  | Omit<MapV4PathOperation, 'id' | 'seed'>
  | Omit<MapV4LabelOperation, 'id' | 'seed'>;

/**
 * Generador de identificadores opacos.
 *
 * Debe producir valores únicos y compatibles con `MAP_DOCUMENT_V4_ID_PATTERN`.
 * Se llama exactamente una vez por operación creada.
 */
export type MapV4IdGenerator = () => string;

/** Resultado tipado de crear una operación v4. */
export type MapV4OperationResult =
  | { readonly ok: true; readonly operation: MapV4Operation }
  | { readonly ok: false; readonly error: MapDocumentV4Error };

/**
 * Crea una operación v4 validada y normalizada.
 *
 * Genera el ID con `generateId` y deriva la semilla del propio ID con
 * `hashMapString`; ambos campos inyectados prevalecen sobre cualquier valor
 * que llegue en `input` en tiempo de ejecución. El candidato se valida dentro
 * de un documento vacío para reutilizar exactamente las mismas reglas que la
 * escritura (rangos, precisión, colores, texto, rotación, capa compatible).
 *
 * Si la validación falla, devuelve su error tipado tal cual. Si pasa, devuelve
 * la operación **normalizada** del documento resultante, no el objeto de
 * entrada.
 */
export function createMapV4Operation(
  input: MapV4OperationInput,
  generateId: MapV4IdGenerator,
): MapV4OperationResult {
  const id = generateId();
  const seed = hashMapString(id);
  const candidate = { ...input, id, seed };

  const result = validateMapDocumentV4({
    ...createEmptyMapDocumentV4(),
    operations: [candidate],
  });

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  const operation = result.document.operations[0];

  if (operation === undefined) {
    return {
      ok: false,
      error: { code: 'MAP_DOCUMENT_V4_INVALID', path: 'operations[0]' },
    };
  }

  return { ok: true, operation };
}

/**
 * Añade una operación ya construida al final del documento.
 *
 * No muta `document` ni `operation`: compone un documento candidato y delega
 * la decisión en `validateMapDocumentV4`. Así se cubren de una vez los IDs
 * duplicados, la capa incompatible, los límites por clase (trazos y sellos),
 * el máximo global de operaciones y el tamaño máximo de JSON, sin truncar ni
 * descartar contenido en silencio.
 */
export function addMapV4Operation(
  document: MapDocumentV4,
  operation: MapV4Operation,
): MapDocumentV4Result {
  return validateMapDocumentV4({
    ...document,
    operations: [...document.operations, operation],
  });
}

/**
 * Añade un lote de operaciones ya construidas al final del documento.
 *
 * Es todo o nada: compone un único documento candidato con todas las
 * operaciones del lote y delega la decisión en `validateMapDocumentV4` una sola
 * vez. Esa única validación cubre todos los rechazos posibles del lote: IDs
 * duplicados entre sí o con los existentes, capa incompatible, límites de
 * trazos, sellos y operaciones totales, y tamaño máximo de bytes. Si algo falla
 * devuelve `{ ok: false, error }` y no modifica nada; nunca trunca ni descarta
 * operaciones en silencio.
 *
 * Un lote vacío devuelve `{ ok: true, document }` con la misma referencia del
 * documento: añadir nada no puede romper la validez de un documento v4 válido,
 * así que no hace falta revalidar ni copiar.
 *
 * No muta `document` ni `operations`: el documento devuelto es nuevo y
 * normalizado, igual que en `addMapV4Operation`.
 */
export function addMapV4Operations(
  document: MapDocumentV4,
  operations: readonly MapV4Operation[],
): MapDocumentV4Result {
  if (operations.length === 0) {
    return { ok: true, document };
  }

  return validateMapDocumentV4({
    ...document,
    operations: [...document.operations, ...operations],
  });
}

/**
 * Quita la operación con el ID indicado.
 *
 * Es inmutable: si el ID no existe devuelve exactamente el mismo documento
 * (misma referencia); si existe, devuelve un documento nuevo con `operations`
 * filtrado y deja intacto el original.
 *
 * No revalida porque eliminar no puede romper la validez de un documento v4
 * válido: el resto de campos no cambia, la lista solo pierde elementos, no
 * aparecen IDs duplicados, ninguna capa pasa a ser incompatible y los límites
 * de operaciones y de bytes solo pueden reducirse. Los arrays `points` de las
 * operaciones restantes se reutilizan sin copiarlos.
 */
export function removeMapV4Operation(
  document: MapDocumentV4,
  operationId: string,
): MapDocumentV4 {
  const exists = document.operations.some(
    (operation) => operation.id === operationId,
  );

  if (!exists) {
    return document;
  }

  return {
    ...document,
    operations: document.operations.filter(
      (operation) => operation.id !== operationId,
    ),
  };
}
