# ADR 0040 — Persistencia del documento de mapa v4: lectura, guardado y duplicado

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-12-02
- **Fecha del documento:** 2026-12-02
- **Issue:** #182 (rebanada 2B de #171, épica #160)
- **Decisiones del registro:** D-064
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0039, ADR 0038, ADR 0036, #171, #181

## Contexto

El [ADR 0039](0039-documento-mapa-v4.md) (D-063) cerró el **dominio puro** del
documento `world-craft-map` v4 en `src/shared/maps/`: forma, canvas, capas,
operaciones, límites, errores, determinismo y `bbox` derivado. La rebanada 2A
(#181) conectó contratos, preload y validación IPC con el puente
`readMapDocumentVersion`, pero **el servicio seguía escribiendo solo v3**: un v4
válido llegaba a `MapsService.save` y se rechazaba con `INVALID_INPUT`. La
persistencia v4 no existía.

El producto vigente sigue siendo el **editor vectorial v3** (ADR 0034, 0035 y
0036) y los mapas v3 no se reescriben. Persistir v4 exige decidir cómo detectar
la versión de lo almacenado, qué documento se crea, cómo se guarda sin que un v4
sobrescriba un v3 (o al revés), cómo se cuenta el contenido, qué pasa con el
estilo y `bounds`, cómo se duplica y cómo se acota el payload IPC. Sin esas
reglas, el duplicado podría generar IDs nuevos que superen los 8 MiB, el
guardado podría consumir una revisión que no escribe, y el IPC parsearía en
profundidad un documento desmedido antes de medir su tamaño: el MEDIUM de
seguridad que dejó abierto 2A.

Este ADR fija la **persistencia de la rebanada 2B**. **No** conecta la
transferencia ni la exportación v4 (2C), **no** implementa el autoguardado ni el
editor raster, **no** convierte mapas v3→v4 y **no** cambia el esquema SQL.

## Decisión

1. **Lectura de v1 a v4 y normalización de v1/v2 a v3.**
   `MapsService.readDocument` usa `parseAnyMapDocumentJson`: v1, v2 y v3 se leen
   con el validador v3 (migran a v3 en memoria) y v4 con el validador v4, sin
   migrar. v5 o superior devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION`; una versión
   desconocida o un JSON ilegible, `MAP_DOCUMENT_INVALID`. La lectura **no
   reescribe la fila**: un documento v1/v2 sigue en la base hasta que el usuario
   lo guarde.

2. **Creación v3 por defecto y v4 opcional.**
   `MapCreateInput.documentVersion?: 3 | 4` vale **3 por defecto** para no
   cambiar el CRUD actual; `maps:create` valida la entrada con
   `z.union([z.literal(3), z.literal(4)]).optional()`. Un mapa v4 nace con
   `createEmptyMapDocumentV4()`: canvas único **2048×1152**, las **seis capas
   canónicas** en orden Z, sin operaciones, con el **estilo v3 por defecto**
   (inerte) y **`bounds: null`**. `layerCount` se calcula con
   `layers.length`, así que es **6** en v4. `duplicate` no acepta versión:
   conserva la del origen.

3. **Bloqueo del cambio de versión antes de escribir.** El orden del guardado es
   **conflicto de revisión → versión → validación → bounds → escritura**.
   `readPersistedMapDocumentVersion` hace un único `JSON.parse` del documento
   almacenado y aplica `readMapDocumentVersion`:

   | Documento almacenado | Versión efectiva |
   |---|---|
   | v1, v2 | 3 (normalización) |
   | v3 | 3 |
   | v4 | 4 |
   | JSON ilegible o versión desconocida | `MAP_DOCUMENT_INVALID` |

   Si la versión entrante es 3 o 4 y no coincide con la efectiva, el servicio
   lanza `MAP_DOCUMENT_VERSION_MISMATCH`; el handler lo traduce a `INVALID_INPUT`
   y **no se consume revisión ni se toca la fila**. Un v1/v2 almacenado sí puede
   guardarse como v3, que es su normalización. Un JSON ilegible tampoco se
   sobrescribe.

4. **v4 en JSON compacto y v3 legible.** `serializeStoredDocument` guarda v4 con
   `serializeAnyMapDocumentCompact`, porque su límite de **8 MiB** se mide sobre
   esa forma normalizada; guardar el JSON legible podría superarlo y multiplicar
   la fila sin aportar nada. v3 conserva el **JSON legible** histórico. La lectura
   acepta ambas formas en las dos versiones: el techo de **64 MiB** de texto
   crudo solo protege la lectura de filas manipuladas o corruptas.

5. **`featureCount` por elementos y `layerCount` por capas.**
   `countMapDocumentElements` cuenta **operaciones** en v4 y **features** en v3.
   `feature_count` se recalcula al crear, guardar y duplicar, de modo que la
   lista de mapas no abre el JSON. En v4 `layerCount` es 6 y en v3 se deriva de
   las capas del documento.

6. **Estilo v3 inerte y `bounds: null` en v4.** v4 todavía no tiene contrato de
   estilo propio: se valida y persiste el **estilo v3 por defecto**, sin efecto
   en el render, para que el mapa se pueda abrir cuando exista el editor v4. El
   encuadre geográfico no aplica a un canvas de operaciones: `bounds` debe ser
   **`null`**. Un `bounds` no nulo en v4 se rechaza con `MAP_BOUNDS_INVALID`
   antes de escribir, en vez de descartarlo en silencio, y no cambia el `CHECK`
   de la tabla. El duplicado v4 fuerza `bounds: null`.

7. **Duplicado v4 con remapeo de IDs y revalidación antes de insertar.**
   `remapMapDocumentV4` reasigna **solo los IDs de las operaciones**; conserva
   canvas, seis capas, orden, `seed`, colores, texto, halo y puntos, no muta el
   documento origen y valida el resultado con `mapDocumentV4Schema`. `duplicate`
   vuelve a validar el documento remapeado con `validateAnyMapDocument` **antes
   de insertar**, incluido el tamaño compacto de **8 MiB**: los UUIDv7 nuevos son
   más largos que los IDs cortos y un documento que cabía puede dejar de caber.
   Un fallo devuelve `MAP_DOCUMENT_INVALID` sin crear fila, y un generador que
   repite o produce IDs inválidos también se traduce a `MAP_DOCUMENT_INVALID` en
   vez de `INTERNAL_ERROR`. v3 sigue usando `remapMapDocument`.

8. **Preflight IPC v4 antes de Zod.** En `maps:save`, el documento se valida con
   `z.unknown().superRefine(preflightMapDocumentV4).pipe(anyMapDocumentSchema)`.
   El preflight cuenta en **O(operaciones)**, sin materializar el árbol, y
   rechaza:

   | Comprobación | Límite |
   |---|---|
   | Operaciones | 20.000 |
   | Trazos (`brush`) | 5.000 |
   | Sellos (`stamp`) | 10.000 |
   | Puntos por operación | 4.096 |
   | Puntos totales | 599.186 (`floor(8 MiB / 14)`) |

   Después, el esquema completo aplica la forma, la normalización y los límites
   finos. v3 no cambia. Esto **mitiga el MEDIUM de 2A** (parseo profundo antes de
   medir el tamaño); queda un residual LOW aceptado: el objeto ya cruzó el canal
   y las cadenas no se acotan en el preflight. El preflight **no** sustituye a la
   validación del servicio ni a la medición compacta real.

9. **Sin migración SQL, sin transferencia v4 y sin editor.** `0010_maps` y
   `user_version` **11** quedan intactas. La **transferencia** de mundos sigue
   escribiendo documentos v3 hasta **2C**; la exportación v4, el autoguardado v4,
   el editor raster y la **conversión v3→v4** no existen. El renderer no cambia:
   el diálogo no ofrece v4, el editor v3 solo monta `version === 3` y un v4
   aparece como `invalid`. `documentVersion` es una capacidad del contrato y del
   servicio, **no una función visible**: v4 se puede crear, leer, guardar y
   duplicar por IPC/servicio, pero no editar, exportar ni transferir desde la
   aplicación.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Migrar v3→v4 automáticamente al guardar** | El documento v3 son features GeoJSON y el v4 son operaciones raster; no hay equivalencia automática. Exigiría copia previa, preservación y un ADR propio, y rompería a los clientes v3. Los mapas v3 no se convierten. |
| **Comparar versiones en el repositorio o con SQL** | El servicio ya tiene la fila y el orden revisión→versión→validación; el repositorio solo escribe y no debe conocer reglas de documento. Un `UPDATE ... WHERE` condicional no explica el motivo ni devuelve un error estable. |
| **Aceptar `bounds` en v4 y descartarlo** | Pérdida silenciosa: el cliente creería guardado un encuadre que no se conserva. Se rechaza con `MAP_BOUNDS_INVALID` y el duplicado nace sin bounds. |
| **Guardar v4 con el JSON legible de v3** | El límite de 8 MiB se mide sobre el compacto normalizado; el legible puede superarlo y multiplicar el tamaño de la fila. v3 conserva legible por compatibilidad y diagnóstico; v4 usa compacto. |
| **Reutilizar `remapMapDocument` de v3 para v4** | Remapea capas y features y no conoce operaciones; aplicarlo a v4 perdería el documento. Se añade un módulo puro específico, `remap-v4.ts`. |
| **Duplicar sin revalidar el tamaño** | Los IDs nuevos son UUIDv7 y pueden engordar el documento por encima de 8 MiB; se insertaría una fila que luego no se podría releer. Fue el MEDIUM de seguridad de 2B, corregido con `validateAnyMapDocument` antes de insertar. |
| **Confiar solo en Zod para acotar el payload IPC** | Zod recorre y normaliza cada punto antes de medir; un payload desmedido consume CPU y memoria. El preflight O(operaciones) rechaza antes y el esquema sigue validando después. |
| **Añadir una columna `document_version` a `maps`** | El documento ya declara `version` y el servicio solo necesita leerla para bloquear el mismatch. Una columna nueva obligaría a migración SQL y a mantener dos fuentes de verdad. |
| **Permitir que v4 se guarde sobre v3 para «actualizar» el mapa** | Cambiaría el formato de un mapa existente sin copia ni consentimiento y lo volvería ilegible para builds v3. La versión de un mapa se fija al crearlo y no cambia al guardar. |

## Consecuencias

### Positivas

- v4 se persiste en la misma tabla `maps`, **sin migración SQL** y sin tocar los
  mapas v3; crear, leer, guardar y duplicar funcionan con el repositorio
  existente.
- El bloqueo de versión evita que un cliente v3 reescriba un v4 y al revés; el
  rechazo es estable, no consume revisión y deja la fila intacta.
- v3 conserva el JSON legible y v4 ocupa el mínimo; el `featureCount` por
  elementos mantiene la lista barata y `layerCount` refleja las seis capas.
- El duplicado v4 es seguro aunque el remapeo engorde el documento, y el origen
  permanece inmutable.
- El preflight cierra el MEDIUM de 2A sin cambiar el canal, la allowlist ni los
  límites de v3.
- Sin dependencias, red, telemetría ni cambios de CSP; todo el flujo es local y
  funciona sin conexión.

### Negativas y riesgos

- **v4 sigue sin ser una función de producto**: no se edita, no se exporta, no
  se transfiere y no se convierte; el editor raster no existe y el autoguardado
  v4 tampoco. Solo hay persistencia por servicio e IPC.
- Hay **dos contratos de documento conviviendo** y un estilo v3 inerte en v4
  hasta que exista un estilo v4; si 2C o el editor necesitan estilo propio,
  habrá que definir otro contrato.
- `bounds` no aplica a v4; un cliente que lo envíe recibe error y el encuadre no
  se conserva.
- El guardado hace **doble `JSON.parse`** del documento almacenado (versión
  persistida y detalle): LOW aceptado, solo coste local de rendimiento.
- La lectura admite hasta **64 MiB crudos** y mide 8 MiB compactos; solo afecta a
  filas corruptas o manipuladas por SQL directo (LOW aceptado).
- El preflight **no acota el tamaño bruto** del objeto IPC ni las cadenas ya
  transportadas (LOW aceptado); el canal ya recibió el payload.
- Duplicar un v4 puede fallar por tamaño si el remapeo crece; el error es
  `MAP_DOCUMENT_INVALID` y no deja fila, pero el usuario no tiene una acción
  directa hasta que exista el editor v4.
- La creación v4 por IPC existe aunque ninguna UI la ofrezca; la documentación y
  el manual no deben presentarla como disponible.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios: no hay UI nueva ni textos visibles. El editor v3 no monta v4 y la ventana 1024/1280/1600 no se toca. |
| Temas (Claro/Oscuro) | Sin cambios de interfaz. El estilo v3 se guarda inerte en v4 y los colores del documento son contenido, no tokens de tema. |
| Accesibilidad | Sin superficie nueva. El editor v3 conserva su navegación, foco y `aria-live`; la futura UI v4 tendrá su propio contrato. |
| Seguridad y privacidad | Preflight IPC v4 antes de Zod, esquema estricto, errores solo con `code`, sin rutas ni SQL en el renderer. Se corrigen el MEDIUM del duplicado y un LOW de IDs; quedan 4 LOW aceptados. Sin secretos, red ni telemetría. |
| Datos y preservación | **Sin migración SQL**: `0010_maps` y `user_version` 11 intactas. Los v3 no se reescriben; v4 no borra ni convierte nada. Copias, papelera y restauración no cambian. |
| Coste | 0 €/mes: ninguna dependencia nueva (Zod ya está fijado), ningún servicio, cuenta ni red. |
| Portabilidad de datos | Los documentos siguen siendo JSON abierto y local, pero el paquete de mundo y la exportación de mapa siguen en v3 hasta 2C; v4 no se transfiere todavía. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Servicio remoto, base de datos o cuenta | No aplica: persistencia local | SQLite y `userData`, sin red ni cuentas | — |
| Crecimiento de la fila v4 | 8 MiB compactos por documento | JSON compacto, límites de 20.000 operaciones y preflight antes de Zod | 2C y editor raster |
| Duplicado que supera el límite | UUIDv7 más largos que los IDs cortos | Revalidar `validateAnyMapDocument` antes de insertar; si falla, no hay fila | 2C |
| Payload IPC desmedido | 64 MiB de texto y 8 MiB compactos | Preflight O(operaciones) de ops/trazos/sellos/puntos antes del esquema | Editor v4 |
| Parseo doble del documento almacenado | Coste local de CPU | LOW aceptado; solo ocurre al guardar | Revisar si el autoguardado v4 lo amplifica |
| Filas corruptas o manipuladas por SQL | Hasta 64 MiB crudos en lectura | Techo de entrada y 8 MiB compactos; el documento ilegible no se sobrescribe | Revisión manual |
| Dependencia de Zod | Ya fijada en el stack; licencia MIT | Sin versión nueva ni librería adicional | — |
| Divergencia entre v3 y v4 | Dos contratos hasta 2C | Despacho único por versión y pruebas de preservación v1–v4 | 2C y conversión |

## Plan de revisión

- La **rebanada 2C de #171** reabre esta decisión para conectar la transferencia
  y la exportación v4: paquete de mundo, formato portable, copia previa,
  preservación y límites. Allí se revisará si el estilo v3 inerte y el
  `bounds: null` siguen siendo suficientes o si hace falta un estilo v4.
- El **autoguardado v4 y el editor raster** reabren la persistencia si necesitan
  un contrato de estilo propio, índice espacial, worker o escritura incremental.
- La **conversión v3→v4** no está cubierta; exigirá su propia issue, copia previa
  verificable y un ADR nuevo. Ningún mapa v3 se reescribe mientras tanto.
- Cambiar el formato de almacenamiento (compacto vs legible), la política de
  mismatch, el contenido del duplicado o los límites del preflight exige un
  **ADR nuevo**; este ADR no se edita para cambiar la decisión.
- Revisar el techo de 64 MiB crudos y el residual del preflight cuando exista la
  transferencia v4, que introduce otra vía de entrada de documentos.

## Referencias

- Issue: #182 (rebanada 2B de #171, épica #160); rebanada 2A: #181.
- Task file y plan aprobado:
  [`tasks/task-issue-182.json`](../../tasks/task-issue-182.json).
- Código de esta rebanada: `src/main/maps/service.ts`,
  `src/main/maps/validation.ts`, `src/main/maps/errors.ts`,
  `src/main/ipc/schemas/maps.ts`, `src/shared/contracts/maps.ts` y
  `src/shared/maps/remap-v4.ts`.
- Pruebas: `tests/unit/maps/remap-v4.test.ts`,
  `tests/unit/maps/handlers.test.ts` y
  `tests/integration/maps/service.test.ts`.
- [`docs/adr/0039-documento-mapa-v4.md`](0039-documento-mapa-v4.md), D-063:
  dominio, límites y errores del documento v4 que esta rebanada persiste sin
  supersederlos.
- [`docs/adr/0038-motor-lienzo-raster.md`](0038-motor-lienzo-raster.md), D-062:
  motor raster, documento determinista y límites del MVP.
- [`docs/adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md`](0036-documento-estilo-mapa-v3-etiquetas-raster.md),
  D-060: documento v3, estilo v3 y límite de 8 MiB que v4 no modifica.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-064.
- [`docs/persistencia.md`](../persistencia.md), §3.5;
  [`docs/arquitectura.md`](../arquitectura.md), §2.23.

## Nota de verificación (2026-12-02)

La rebanada 2B se verificó en la rama `feat/issue-182-map-v4-persistence` y **no
cambia la decisión**:

- `MapsService.readDocument` despacha v1–v4; `create` acepta
  `documentVersion: 4` (defecto 3); `save` bloquea el cambio de versión
  (`MAP_DOCUMENT_VERSION_MISMATCH` → `INVALID_INPUT`, sin consumir revisión),
  guarda v4 compacto y v3 legible, cuenta operaciones en v4 y rechaza `bounds`
  no nulos. `duplicate` v4 usa `remapMapDocumentV4` y revalida el resultado antes
  de insertar.
- El preflight IPC v4 acota operaciones, trazos, sellos y puntos antes de Zod y
  mitiga el MEDIUM de 2A.
- **QA: PASS** (2026-12-02): 44 pruebas de remapeo, handlers, contratos y
  despacho, 21 de integración y 116 de documentos v1–v4 en verde; typecheck,
  lint, build y 1.467 unitarias en verde.
- **Seguridad: PASS con 0 HIGH**, 1 MEDIUM y 1 LOW corregidos y 4 LOW aceptados.
  El MEDIUM del duplicado sobre 8 MiB se cerró revalidando antes de insertar.
- **v3 y SQL intactos**: `0010_maps` y `user_version` 11 no cambian; no hay
  transferencia, exportación, UI, CSP ni dependencias nuevas.
- La transferencia y la exportación v4 son **2C**; el autoguardado y el editor
  raster siguen pendientes y la conversión v3→v4 no existe. Manual y
  `CHANGELOG.md` quedan como **no aplica** porque no hay cambio visible.

## Nota de verificación 2C-a (2026-12-02)

La rebanada 2C-a de #171 (issue #185) se verificó en la rama
`feat/issue-185-map-v4-export` y **no cambia esta decisión**. El formato de
paquete y la exportación condicional se documentan en el
[ADR 0041](0041-exportacion-paquete-mundo-v4.md) (D-065):

- La persistencia v4 sigue intacta: `MapsService` lee v1–v4, crea v4 con seis
  capas, estilo v3 inerte y `bounds: null`, bloquea el cambio de versión y
  duplica con remapeo. `0010_maps` y `user_version` 11 no cambian.
- El paquete de mundo sube a **`formatVersion: 4`** solo si algún mapa lleva
  documento v4; un mundo v3 sigue exportando **3** con el mismo `world.json`.
  El manifiesto acepta 1–4 y `world.json` v4 admite documentos v3/v4 con
  `bounds: null` para v4.
- La exportación v4 es compacta, cuenta operaciones y respeta 8 MiB por documento
  y 256 MiB para `world.json`; un fallo no deja paquete parcial.
- La **importación v4 no está implementada**: se rechaza con
  `TRANSFER_FORMAT_UNSUPPORTED` tras los checksums y antes de extraer. La
  completará 2C-b. v1/v2/v3 se importan igual.
- **QA: PASS** y **seguridad: PASS con 0 HIGH y 0 MEDIUM** (1 LOW aceptado).
  Sin SQL, UI, editor raster ni conversión; manual y `CHANGELOG.md` siguen como
  **no aplica**.
