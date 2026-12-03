# ADR 0041 — Exportación y paquete de mundo v4: formato condicional y rechazo de importación

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-12-02
- **Fecha del documento:** 2026-12-02
- **Issue:** #185 (rebanada 2C-a de #171, épica #160)
- **Decisiones del registro:** D-065
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0040, ADR 0039, ADR 0034, #171, #182

## Contexto

El [ADR 0039](0039-documento-mapa-v4.md) (D-063) cerró el dominio del documento
`world-craft-map` v4 y el [ADR 0040](0040-persistencia-documento-mapa-v4.md)
(D-064) conectó su persistencia: lectura v1–v4, creación v3/v4, guardado con
bloqueo de versión y duplicado con remapeo. Sin embargo, la **transferencia y la
exportación seguían escribiendo solo v3**: un documento v4 creado por IPC o
servicio no podía viajar en el paquete de mundo y se habría rechazado al
validarlo. La rebanada 2C de #171 se trocea en **2C-a** (formato de paquete y
exportación) y **2C-b** (importación y plan).

El formato `world-craft-world` v3 (ADR 0029, 0031 y 0034) es el contrato que
usan la exportación, la importación y la biblioteca total. Subir siempre a la
versión 4 rompería a los lectores anteriores y engordaría paquetes sin mapas
v4; mantener siempre la 3 impediría exportar los mapas v4 que ya se persisten.
Hace falta una regla **condicional y verificable** que no reescriba los
paquetes existentes.

Este ADR fija el **formato y la exportación de la rebanada 2C-a**. **No
implementa la importación v4** (2C-b), **no** abre el editor raster, **no**
convierte mapas v3→v4, **no** cambia el esquema SQL y **no** añade UI ni
dependencias.

## Decisión

1. **Formato máximo 4 y lectura de 1 a 4.**
   `TRANSFER_FORMAT_VERSION` vale **4** (versión máxima admitida);
   `TRANSFER_FORMAT_VERSION_V3` y `TRANSFER_FORMAT_VERSION_V4` valen **3** y
   **4**. `assertSupportedTransferFormat` rechaza un `formatVersion` **mayor que
   4** con `TRANSFER_FORMAT_UNSUPPORTED`; el lector acepta **1, 2, 3 y 4**. La
   constante máxima **no** es la versión de escritura: escribir 4 siempre
   rompería la compatibilidad hacia atrás.

2. **La versión del paquete la decide el dataset, no el servicio.**
   `buildExportDataset` recorre los mapas **una sola vez**: valida cada
   documento con `parseAnyMapDocumentJson` (v1/v2 se normalizan a v3; v4 viaja
   tal cual) y cuenta su contenido con `countMapDocumentElements`. El paquete
   sube a **4 solo si al menos un mapa lleva documento v4**; si todos son v3,
   sigue siendo **3**. `service.ts` consume `dataset.world.formatVersion` al
   construir el manifiesto y no calcula la versión por su cuenta.

3. **Manifiesto de 1 a 4 y coherencia manifiesto↔mundo.**
   El esquema estricto del manifiesto admite `formatVersion` **1, 2, 3 y 4**;
   `createManifest` recibe una versión **obligatoria** y escribe la calculada por
   el dataset. `schemaVersion` sigue siendo el `user_version` de la base
   (**11**). `verifyWorldAgainstManifest` exige que un manifiesto **1 o 2** se
   corresponda con un mundo normalizado a **3**, y que **3↔3** y **4↔4**; una
   combinación incoherente invalida el paquete. Un `formatVersion` 5 o superior
   se rechaza antes del parse estricto.

4. **`world.json` v4 con documentos v3/v4; v3 solo admite v3.**
   - `worldV3TransferSchema` **no cambia**: un paquete v3 solo puede contener
     documentos de mapa v3. Un v4 dentro de un mundo v3 se rechaza.
   - `worldV4TransferSchema` es un esquema separado con `formatVersion: 4` y un
     bloque `maps` cuyo `document` es la **unión v3/v4**. El paquete v4 puede
     mezclar documentos v3 y v4; los v3 conservan su forma y sus `bounds`.
   - Invariante: **v3 ⇒ documentos v3; v4 ⇒ documentos v3 o v4**. Un paquete v1
     o v2 se sigue normalizando a v3 con `maps: []`; las reglas de v3 no se
     relajan.
   - `mapV4Schema` exige **`bounds: null`** cuando el documento es v4 (el encuadre
     geográfico no aplica al canvas de operaciones) y conserva los bounds de un
     documento v3 dentro del mismo paquete.
   - `assertMapDocuments` valida cada documento con el validador de su versión
     (`validateMapDocument` en v3, `validateAnyMapDocument` en v4) y mapea los
     límites de tamaño de ambos a `TRANSFER_LIMIT_EXCEEDED`; el resto de errores
     se traduce a `TRANSFER_WORLD_INVALID`.

5. **Exportación v4 compacta, recuento por operaciones y límites.**
   - v3 conserva el `world.json` **legible** histórico; v4 se serializa
     **compacto** con `JSON.stringify`, para que el límite de 8 MiB por documento
     y el tamaño del paquete midan la misma forma.
   - `featureCount` se recalcula con `countMapDocumentElements`: **operaciones**
     en v4 y **features** en v3. No se copia el valor denormalizado de la fila.
   - Cada documento v4 se limita a **8 MiB compactos**; un exceso lanza
     `TRANSFER_LIMIT_EXCEEDED` antes de crear el ZIP. `world.json` se limita a
     **256 MiB** (`TRANSFER_WORLD_JSON_MAX_BYTES`) y se comprueba **antes** de
     abrir el writer.
   - Se conservan el documento v4 completo (canvas, seis capas, operaciones,
     semillas y anotaciones), el estilo v3 inerte, `bounds: null` en los
     documentos v4, la revisión, la miniatura y los assets. Un fallo **no
     publica** `.zip` ni deja `.partial`: el `catch` limpia el temporal y el
     destino anterior queda intacto.

6. **Importación v4 rechazada de forma temprana hasta 2C-b.**
   `staging.ts` rechaza un manifiesto **`formatVersion: 4`** con
   `TRANSFER_FORMAT_UNSUPPORTED` **después** de validar el manifiesto y los
   checksums de `world.json`, y **antes** de extraer assets o escribir staging.
   Una defensa adicional rechaza un `world.json` v4 dentro de un manifiesto v3.
   Los paquetes **v1, v2 y v3 se siguen importando igual**. La importación v4
   (plan, remapeo y preservación) es **2C-b** y no se presenta como disponible.

7. **Sin SQL, UI, conversión ni dependencias.**
   `0010_maps` y `user_version` **11** quedan intactas; no hay migración. El
   renderer, el editor v3, los canales IPC, la CSP y las dependencias no cambian:
   la exportación ya existía y solo cambia el formato que produce. **No hay
   conversión v3→v4** y un mapa v3 no se reescribe. Los paquetes v1/v2/v3
   anteriores siguen leyéndose; un build anterior a esta rebanada **no puede leer
   un paquete v4** (debe actualizarse) y los datos del usuario no se tocan.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Escribir siempre `formatVersion: 4`** | Rompe a los lectores anteriores y engorda el paquete aunque no haya mapas v4. La versión debe describir el contenido, no la build. |
| **Mantener `formatVersion: 3` hasta que exista el editor v4** | Un mapa v4 ya persistido no podría exportarse: su documento se rechazaría y el usuario perdería la salida portable. |
| **Una sola unión de mundo v3/v4 sin esquema v4 separado** | Aceptaría documentos v4 dentro de un mundo v3 y rompería el invariante que protege a los lectores v3. Se mantienen dos esquemas y dos validadores. |
| **Calcular la versión en el servicio con un segundo parseo** | Duplica el trabajo sobre el `world.json` completo y puede divergir de los documentos ya normalizados por el dataset. Decide solo `dataset.ts`. |
| **Importar v4 en la misma rebanada** | Exige plan, remapeo de operaciones, staging y publicación transaccional; mezclarlo con exportación supera el tamaño de una sesión (regla 9). 2C-a solo rechaza y 2C-b importa. |
| **Escribir `world.json` v4 legible** | El límite de 8 MiB se mide sobre el compacto normalizado; el legible puede superarlo y multiplicar el tamaño del paquete. Se decidió compacto en el plan de 2C-a. |
| **Subir el límite de 8 MiB o el de 256 MiB** | Ocultaría el crecimiento del documento y del paquete; los límites son parte del contrato de v4 y cambiarlos exige un ADR nuevo. |
| **Permitir `bounds` en un documento v4** | El encuadre geográfico no aplica a un canvas de operaciones y guardarlo en silencio sería una pérdida de datos. Se exige `null`, igual que en persistencia. |

## Consecuencias

### Positivas

- Un mundo con al menos un mapa v4 ya se exporta sin perder su documento,
  canvas, capas, operaciones, semillas ni anotaciones.
- Un mundo solo v3 sigue exportándose **exactamente como antes**; los paquetes
  v1/v2/v3 se leen igual y no hay migración SQL.
- La versión condicional evita romper a los lectores anteriores y mantiene
  pequeños los paquetes sin mapas v4.
- La coherencia manifiesto↔mundo y los checksums impiden que un paquete
  incoherente se importe a medias.
- El rechazo temprano de la importación v4 no extrae assets, no escribe staging y
  deja claro qué falta hasta 2C-b.
- Sin dependencias, red, telemetría ni cambios de CSP; todo el flujo es local.

### Negativas y riesgos

- **La importación v4 no existe todavía**: un paquete v4 exportado por esta build
  no se puede importar hasta 2C-b. El archivo sigue siendo legible e inspeccionable
  como ZIP/JSON.
- **v4 sigue sin ser una función de producto**: no se edita, no hay editor raster
  y no se convierte desde v3. La exportación de v4 solo es alcanzable por el
  servicio/IPC, no por la UI actual.
- Hay **dos contratos de mundo conviviendo** (v3 y v4) y dos validadores de
  documento; cualquier cambio futuro debe mantener el invariante v3 ⇒ v3.
- Un build anterior a 2C-a no puede leer un paquete v4; es una incompatibilidad
  esperada y documentada, no una pérdida de datos.
- El estilo v3 inerte y `bounds: null` se exportan tal cual; si el futuro estilo
  v4 cambia, habrá que revisar el formato.
- La exportación v4 compacta no es legible a simple vista sin formatear; la
  inspección manual del JSON es menos cómoda que en v3.
- El rechazo de importación v4 comparte `TRANSFER_FORMAT_UNSUPPORTED` con las
  versiones futuras: el mensaje no distingue «aún no soportado» de «paquete más
  nuevo», pero el código es estable y común.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios: no hay UI nueva ni textos visibles. El diálogo de exportación existente sigue igual; la ventana 1024/1280/1600 no se toca. |
| Temas (Claro/Oscuro) | Sin cambios de interfaz. Los colores del documento v4 son contenido, no tokens de tema. |
| Accesibilidad | Sin superficie nueva. El diálogo y el progreso de transferencia conservan su contrato. |
| Seguridad y privacidad | ZIP con allowlist, checksums SHA-256 y límites ya existentes; se añade la unión v3/v4 de documentos, el rechazo temprano de importación y los límites 8 MiB/256 MiB. Sin secretos, red ni telemetría. |
| Datos y preservación | **Sin migración SQL**: `0010_maps` y `user_version` 11 intactas. Un mundo v3 se exporta igual; un v4 conserva documento, assets, miniatura, estilo y bounds. Un fallo no deja paquete parcial. |
| Coste | 0 €/mes: ninguna dependencia nueva (`yauzl`/`yazl` ya estaban fijadas), sin servicios ni cuentas. |
| Portabilidad de datos | El paquete v4 es JSON/ZIP abierto y local; la exportación ya lo produce, pero la **importación v4 queda pendiente de 2C-b** y no se ofrece en la UI. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Servicio remoto o cuota de nube | No aplica: exportación local | ZIP y JSON en el destino elegido por el usuario | — |
| Crecimiento del documento v4 | 8 MiB compactos por documento | Serialización compacta y `TRANSFER_LIMIT_EXCEEDED` antes del writer | 2C-b y editor |
| Crecimiento de `world.json` | 256 MiB | Comprobación antes de crear el ZIP; el `.partial` se limpia | Revisar si aparecen mapas reales |
| Paquete v4 ilegible en builds anteriores | Incompatibilidad esperada | Documentar la versión y mantener v1/v2/v3; el usuario actualiza | Publicación |
| Importación v4 a medias | No debe escribir nada | Rechazo tras checksums y antes de extraer; prueba de no escritura | 2C-b |
| Divergencia v3/v4 | Dos esquemas y validadores | Invariante v3 ⇒ v3; pruebas de mundo mixto y de rechazo | 2C-b y conversión |
| Dependencias de ZIP | `yauzl`/`yazl` MIT ya fijadas | Sin versión nueva ni librería adicional | — |
| Datos corruptos o manipulados | Checksums y límites | SHA-256 de `world.json` y assets; Zod estricto | Revisión manual |

## Plan de revisión

- La **rebanada 2C-b de #171** reabre la decisión para implementar la
  importación v4: plan, remapeo de operaciones, staging, publicación
  transaccional y preservación. Allí se elimina el rechazo temprano con su ADR o
  nota de verificación.
- El **editor raster de producto** y el autoguardado v4 llegaron en 172A (#190)
  y 172B (#191); **la pintura y la conversión v3→v4 siguen pendientes**. Si la
  pintura necesita un estilo v4 propio, se revisará el estilo v3 inerte
  exportado.
- La **conversión v3→v4** no está cubierta y exigirá su propia issue, copia
  previa y un ADR nuevo; ningún mapa v3 se reescribe.
- Cambiar el formato condicional, los límites de 8 MiB/256 MiB, la política de
  `bounds`, el contenido del paquete o el rechazo de importación exige un **ADR
  nuevo**; este ADR no se edita para cambiar la decisión.
- La publicación de la build que produce paquetes v4 revisará el aviso de
  compatibilidad en el manual y el changelog cuando la UI pueda crear mapas v4.

## Referencias

- Issue: #185 (rebanada 2C-a de #171, épica #160); rebanada 2B: #182.
- Task file y plan aprobado:
  [`tasks/task-issue-185.json`](../../tasks/task-issue-185.json).
- Código de esta rebanada: `src/shared/contracts/transfer.ts`,
  `src/main/transfer/format/version.ts`,
  `src/main/transfer/format/manifest.ts`,
  `src/main/transfer/format/world.ts`,
  `src/main/transfer/export/dataset.ts`,
  `src/main/transfer/export/service.ts` y
  `src/main/transfer/import/staging.ts`.
- Pruebas: `tests/unit/transfer/contracts.test.ts`,
  `tests/unit/transfer/manifest.test.ts`,
  `tests/unit/transfer/world.test.ts`,
  `tests/unit/transfer/dataset.test.ts`,
  `tests/integration/transfer/export.test.ts` y
  `tests/integration/transfer/import.test.ts`.
- [`docs/adr/0040-persistencia-documento-mapa-v4.md`](0040-persistencia-documento-mapa-v4.md),
  D-064: persistencia v4 que esta rebanada exporta sin supersederla.
- [`docs/adr/0039-documento-mapa-v4.md`](0039-documento-mapa-v4.md), D-063:
  dominio, límites y errores del documento v4.
- [`docs/adr/0034-editor-mapas-m2-02.md`](0034-editor-mapas-m2-02.md), D-058:
  formato de mundo v3, transferencia y producto vectorial vigente.
- [`docs/formato-de-exportacion.md`](../formato-de-exportacion.md),
  [`docs/persistencia.md`](../persistencia.md) y
  [`docs/arquitectura.md`](../arquitectura.md), §2.17 y §2.23.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-065.

## Nota de verificación (2026-12-02)

La rebanada 2C-a se verificó en la rama
`feat/issue-185-map-v4-export` (apilada sobre 2B) y **no cambia la decisión**:

- Formato máximo 4 y lectura 1–4; `createManifest` escribe la versión del
  dataset; `worldV4TransferSchema` admite documentos v3/v4 con `bounds: null`
  para v4; `worldV3TransferSchema` sigue rechazando v4. `schemaVersion` 11.
- La exportación produce v4 compacto con `featureCount` por operaciones, límites
  de 8 MiB por documento y 256 MiB para `world.json`, y no deja `.zip` ni
  `.partial` si falla. Un mundo v3 se exporta igual que antes.
- La importación v4 se rechaza con `TRANSFER_FORMAT_UNSUPPORTED` tras los
  checksums y antes de extraer; v1/v2/v3 se siguen importando y no se escribe
  mundo, staging ni assets.
- **QA: PASS** (2026-12-02): 122 pruebas unitarias de transferencia y 70 de
  integración en verde; typecheck, lint y build OK. **Seguridad: PASS con 0 HIGH
  y 0 MEDIUM**, 1 LOW aceptado por fixtures sintéticos de rutas.
- **Sin SQL, UI, editor ni conversión**: `0010_maps` y `user_version` 11
  intactas; sin dependencias nuevas. Manual y `CHANGELOG.md` quedan como **no
  aplica** porque la UI todavía no crea mapas v4. La importación v4 y el editor
  raster siguen pendientes (2C-b y editor).

## Nota de verificación 2C-b (2026-12-02)

La rebanada 2C-b de #171 (issue #187) se verificó en la rama
`feat/issue-187-map-v4-import` y **no cambia esta decisión**. La importación v4
se documenta en el [ADR 0042](0042-importacion-paquete-mundo-v4.md) (D-066):

- **Se elimina el rechazo de importación** que fijó el punto 6: `staging.ts` ya
  acepta manifiesto y mundo v4, `StagedImport.world` es la unión
  `WorldTransfer` y se conservan checksums, límites, allowlist y coherencia
  manifiesto↔mundo. La **importación v4 pasa de pendiente a implementada**.
- El plan acepta v1–v4 con `AnyMapDocument`, exige `bounds: null` en v4, cuenta
  operaciones y remapea los IDs de operaciones sin mutar el origen; el plan se
  escribe compacto si hay v4. Un paquete v4 se importa como mundo nuevo y
  conserva documento, canvas, capas, operaciones, semillas, anotaciones, estilo,
  miniatura y assets.
- Un **manifiesto 3 con mundo 4** se rechaza con `TRANSFER_MANIFEST_INVALID`.
  v1/v2/v3 se siguen importando igual y v3 no se convierte.
- El **mapa v4 importado es visible pero no editable** hasta el editor raster;
  aparece en la lista con el estado `invalid` y no hay pérdida de datos.
- **QA: PASS** y **seguridad: PASS con 0 HIGH y 0 MEDIUM** (3 LOW aceptados).
  Sin SQL, UI nueva, editor raster ni conversión; `0010_maps` y `user_version` 11
  siguen intactas. Manual §4.6 y `CHANGELOG.md` se actualizan porque la
  importación v4 es visible.
