# ADR 0042 — Importación del paquete de mundo v4: staging, plan y mapa no editable

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-12-02
- **Fecha del documento:** 2026-12-02
- **Issue:** #187 (rebanada 2C-b de #171, épica #160)
- **Decisiones del registro:** D-066
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0041, ADR 0040, ADR 0039, #171, #185

## Contexto

El [ADR 0041](0041-exportacion-paquete-mundo-v4.md) (D-065) cerró la
**exportación** del paquete de mundo v4: el formato condicional 3/4, el
manifiesto 1–4, `world.json` v4 con documentos v3/v4, la serialización compacta y
los límites de 8 MiB por documento y 256 MiB para `world.json`. Para no mezclar
exportación e importación en la misma sesión, la rebanada dejó la **importación
v4 rechazada** con `TRANSFER_FORMAT_UNSUPPORTED` después de los checksums y antes
de extraer assets. La rebanada 2C-b de #171 completa el circuito.

El rechazo era deliberado y temporal, pero dejaba un hueco real: un paquete v4
exportado por World Craft no se podía volver a importar en ninguna instalación.
La importación v4 exige decidir cómo acepta el staging un mundo v4, cómo tipa el
plan un documento v3/v4, cómo se remapean las operaciones sin mutar el paquete,
cómo se cuenta el contenido, cuándo se exige `bounds: null` y cómo se escribe el
plan para no medir dos formas distintas del mismo documento.

También hay una consecuencia visible que no existía en 2B ni en 2C-a: al
importar un paquete v4, **el mundo y sus mapas aparecen en la lista**. El mapa
v4 todavía no tiene editor raster de producto, así que debe quedar claro que se
conserva completo pero **no se puede editar**. Este ADR fija la importación de
2C-b; **no** abre el editor raster, **no** convierte mapas v3→v4, **no** cambia
el esquema SQL y **no** añade UI ni dependencias.

## Decisión

1. **El staging acepta manifiesto y mundo v4.**
   Se eliminan los dos guards de `staging.ts` que rechazaban `formatVersion: 4`
   (el del manifiesto y la defensa de un `world.json` v4 dentro de un manifiesto
   v3). `StagedImport.world` pasa de `WorldTransferV3` a la unión
   **`WorldTransfer`** (v3 o v4). Se conservan sin cambios el esquema estricto,
   `schemaVersion` frente al `user_version` instalado, los checksums SHA-256, los
   límites de tamaño y entradas, la allowlist de rutas y la coherencia
   manifiesto↔mundo. Un **manifiesto 3 con mundo 4** (o al revés) se rechaza con
   `TRANSFER_MANIFEST_INVALID`; la coherencia 3↔3 y 4↔4 sigue siendo la de 2C-a.
   Los paquetes v1, v2 y v3 se importan exactamente igual que antes.

2. **El plan acepta v1–v4 y el documento del plan es una unión.**
   `planMapDocumentSchema` usa `parseAnyMapDocument` (v1/v2 se normalizan a v3,
   v3 se valida y v4 se conserva sin migrar). Un error de tamaño
   (`MAP_DOCUMENT_TOO_LARGE` o `MAP_DOCUMENT_V4_TOO_LARGE`) se traduce a
   `TRANSFER_LIMIT_EXCEEDED`, como ya hace `world.ts`; el resto es contenido
   inválido. `ImportPlan['maps'][number]['document']` pasa a **`AnyMapDocument`**
   y desaparece el `as unknown as` del plan. `service` y `repository` no cambian
   ni necesitan casts: `repository.insertMaps` ya serializa con
   `JSON.stringify` compacto.

3. **v4 exige `bounds: null` y recuento por elementos.**
   `planMapSchema.superRefine` comprueba las coherencias que dependen de la
   versión: un documento v4 con `bounds` no nulo produce un issue en `bounds`, y
   `featureCount` debe coincidir con `countMapDocumentElements` (operaciones en
   v4 y features en v3). Se retira la segunda llamada a `validateMapDocument`
   sobre el valor que ya validó el transform: era un segundo parse de hasta
   8 MiB en el hilo principal. Las capas canónicas, el estilo v3, la miniatura y
   la revisión se conservan; un v4 inválido se rechaza antes de escribir.

4. **Remapeo v4 de operaciones, sin mutar el origen.**
   `createImportPlan` ramifica por `document.version`: v4 usa
   `remapMapDocumentV4` (solo reasigna los **IDs de operaciones**) dentro de un
   `try/catch` que traduce cualquier fallo a `TRANSFER_WORLD_INVALID`; v3 sigue
   con `remapMapDocument`. El remapeo conserva canvas, seis capas, orden, `seed`,
   colores, texto, halo y puntos. Una **`validateAnyMapDocument` final** valida el
   documento ya remapeado (incluido el compacto de 8 MiB) antes de insertarlo.
   El documento del paquete **no se muta**. `featureCount` se recalcula con
   `countMapDocumentElements` y no se confía en el valor denormalizado.

5. **Plan compacto cuando hay v4 y límite de 512 MiB.**
   `writeImportPlan` escribe el `plan.json` **compacto** si algún mapa lleva
   documento v4, para que el límite de **512 MiB** y el tamaño del documento
   midan la misma forma. Sin v4 se conserva el JSON legible histórico. La
   comprobación de tamaño, la reserva de espacio y el round-trip del plan no
   cambian.

6. **Importación transaccional y sin restos.**
   El flujo conserva staging en `imports/.tmp/<operationId>` y assets en
   `assets/.tmp/<operationId>/<worldId>`, una única transacción y el renombrado
   antes del commit. Las filas se insertan en orden de claves foráneas, con los
   mapas después de sus miniaturas. Un v4 inválido, un `bounds` no nulo, un
   checksum o un paquete mixto se rechazan antes de escribir; un fallo no deja
   mundo, staging ni assets parciales. La importación solo añade un mundo nuevo:
   no fusiona, no sobrescribe y no crea copia previa.

7. **El mapa v4 importado es visible, pero no editable.**
   Un paquete v4 se importa como mundo nuevo y conserva documento, canvas,
   capas, operaciones, semillas, anotaciones, estilo, `bounds: null`, miniatura y
   assets. El mundo y sus mapas aparecen en la lista; un mapa v4 se muestra con
   su tarjeta y su recuento, pero el editor v3 no lo monta y la vista cae en el
   estado **`invalid`/no editable** hasta que exista el **editor raster**. No hay
   pérdida de datos: el documento se conserva y el mundo puede volver a
   exportarse en un paquete v4. Un mapa v3 del mismo paquete se abre y se edita
   como siempre. **v3 no se convierte a v4.**

8. **Sin SQL, UI nueva, editor raster ni conversión.**
   `0010_maps` y `user_version` **11** quedan intactas; no hay migración. No se
   añaden canales IPC, componentes, textos ni dependencias: la visibilidad del
   mundo y del mapa v4 usa la lista existente y el estado `invalid` que ya
   existía. **No hay conversión v3→v4** y ningún mapa v3 se reescribe.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Mantener el rechazo de v4 hasta que exista el editor raster** | Un paquete exportado por World Craft no se podría reimportar y la salida portable quedaría rota justo cuando v4 ya se persiste y exporta. |
| **Un comando o flujo de importación separado para v4** | Duplicaría staging, plan, remapeo y transacción, y volvería a dividir la validación de un mismo formato. El plan ya despacha por versión. |
| **Escribir siempre el plan compacto** | Cambia sin necesidad el `plan.json` legible de los paquetes v1/v2/v3 y complica la inspección manual que ya funciona. Se conserva legible sin v4. |
| **Escribir siempre el plan legible** | El límite de 512 MiB y el tamaño del documento se miden sobre el compacto normalizado; el legible puede superarlo y engordar el staging. |
| **Convertir v3→v4 al importar** | La conversión no existe, cambiaría la forma del documento y exigiría su propio ADR, copia previa y pruebas. v3 se conserva tal cual. |
| **Aceptar `bounds` en un documento v4** | El encuadre geográfico no aplica al canvas de operaciones y guardarlo en silencio sería una pérdida de datos. Se exige `null`, igual que en persistencia. |
| **Validar dos veces el documento v4 en el plan** | Repite un parse de hasta 8 MiB en el hilo principal sobre un valor que el transform ya validó. Se dejan las coherencias de `bounds` y `featureCount`. |
| **Abrir el mapa v4 con el editor v3 en solo lectura** | El editor v3 espera features GeoJSON y capas v3; montar un v4 daría una vista falsa o rota. Se mantiene el estado `invalid` hasta el editor raster. |
| **Confiar en el `featureCount` del paquete** | Es un valor denormalizado y manipulable; el recuento se recalcula por elementos y se contrasta en el esquema y en el plan. |

## Consecuencias

### Positivas

- Un paquete v4 exportado por World Craft ya se puede importar y conserva todo su
  contenido, incluidas las operaciones, semillas, capas y anotaciones.
- La importación cierra el circuito de 2C sin tocar el esquema SQL ni los mapas
  v3, y mantiene la lectura de paquetes v1/v2/v3.
- El plan tiene un único tipo de documento (`AnyMapDocument`) y el despacho por
  versión evita casts y reglas duplicadas.
- El mapa v4 importado es visible y exportable; no se pierde nada aunque todavía
  no se pueda editar.
- Los checksums, límites, allowlist y la coherencia manifiesto↔mundo siguen
  protegiendo la importación.

### Negativas y riesgos

- **El mapa v4 importado no se puede editar**: la lista y el editor muestran el
  estado `invalid` hasta que exista el editor raster. Es una limitación de
  producto visible y debe explicarse en el manual.
- La importación acepta un formato que la UI todavía no puede editar; un usuario
  puede esperar más de lo que la build ofrece si no lee el aviso.
- Conviven dos contratos de documento y dos remapeos; cualquier cambio futuro
  debe pasar por `validateAnyMapDocument` y mantener v3 ⇒ v3.
- El plan compacto con v4 no es legible a simple vista sin formatearlo; el plan
  v3 conserva la forma histórica.
- El doble parseo del documento v4 (worker y proceso principal) sigue teniendo
  coste en paquetes grandes, acotado por los límites de 8 MiB y 20.000
  operaciones.
- Un build anterior a 2C-b no puede importar un paquete v4; es una
  incompatibilidad esperada y documentada, no una pérdida de datos.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin UI nueva: el mundo y los mapas v4 usan la lista existente. La ventana 1024/1280/1600 y los textos no cambian. |
| Temas (Claro/Oscuro) | Sin cambios de interfaz. El estado `invalid` ya tiene su contrato visual en ambos temas. |
| Accesibilidad | Sin superficie nueva; el aviso de mapa no editable conserva el estado `invalid` accesible existente. |
| Seguridad y privacidad | Se mantienen allowlist, checksums SHA-256, límites y validación Zod; el plan v4 se valida y se remapea sin mutar el origen. Sin red ni telemetría. |
| Datos y preservación | **Sin migración SQL**: `0010_maps` y `user_version` 11 intactas. Un paquete v4 se importa completo y un fallo no deja mundo, staging ni assets parciales. v1/v2/v3 siguen igual. |
| Coste | 0 €/mes: sin dependencias nuevas ni servicios. |
| Portabilidad de datos | El paquete v4 ya se puede importar en esta build y volver a exportar; un build anterior no lo lee y debe actualizarse. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Servicio remoto o cuota de nube | No aplica: importación local | ZIP y JSON en el equipo del usuario | — |
| Documento v4 que supera el límite | 8 MiB compactos y 20.000 operaciones | `TRANSFER_LIMIT_EXCEEDED` antes de escribir; preflight y validación final | Editor raster |
| Plan con v4 demasiado grande | 512 MiB y reserva 2× | Plan compacto con v4 y comprobación antes de escribir | Revisar con mapas reales |
| Paquete v4 incoherente | Manifiesto 3 + mundo 4 | `verifyWorldAgainstManifest` → `TRANSFER_MANIFEST_INVALID` | Pruebas de integración |
| Importación a medias | No debe escribir nada | Transacción única, staging aislado y limpieza; prueba de no escritura | 2C-b y siguientes |
| Mapa v4 visible sin editor | Estado `invalid` | Manual y changelog explican que no se edita hasta el editor raster | Editor raster |
| Divergencia v3/v4 | Dos esquemas y validadores | Despacho único por versión y `validateAnyMapDocument` final | Conversión v3→v4 |
| Dependencias de ZIP | `yauzl`/`yazl` MIT ya fijadas | Sin versión nueva ni librería adicional | — |

## Plan de revisión

- El **editor raster de producto** reabre la edición de los mapas v4 importados y
  sustituirá el estado `invalid` por el editor real; si cambia el contrato del
  documento, se revisará este ADR con una nota de verificación.
- La **conversión v3→v4** no está cubierta y exigirá su propia issue, copia
  previa y un ADR nuevo; ningún mapa v3 se reescribe.
- Cambiar los límites de 8 MiB/512 MiB, la política de `bounds`, la coherencia
  manifiesto↔mundo, el remapeo o el formato del plan exige un **ADR nuevo**;
  este ADR no se edita para cambiar la decisión.
- La publicación de la build que importa v4 revisará el aviso de compatibilidad
  del manual y el changelog mientras no exista el editor raster.

## Referencias

- Issue: #187 (rebanada 2C-b de #171, épica #160); 2C-a: #185.
- Task file y plan aprobado:
  [`tasks/task-issue-187.json`](../../tasks/task-issue-187.json).
- Código de esta rebanada: `src/main/transfer/import/staging.ts`,
  `src/main/transfer/import/plan.ts` y
  `src/shared/maps/document-dispatch.ts`.
- Pruebas: `tests/unit/transfer/plan.test.ts` y
  `tests/integration/transfer/import.test.ts`.
- [`docs/adr/0041-exportacion-paquete-mundo-v4.md`](0041-exportacion-paquete-mundo-v4.md),
  D-065: formato, exportación y rechazo temporal que esta rebanada elimina.
- [`docs/adr/0040-persistencia-documento-mapa-v4.md`](0040-persistencia-documento-mapa-v4.md),
  D-064: persistencia v4 que la importación reutiliza.
- [`docs/adr/0039-documento-mapa-v4.md`](0039-documento-mapa-v4.md), D-063:
  dominio, límites y errores del documento v4.
- [`docs/formato-de-exportacion.md`](../formato-de-exportacion.md),
  [`docs/persistencia.md`](../persistencia.md) y
  [`docs/arquitectura.md`](../arquitectura.md), §2.17 y §2.23.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-066.

## Nota de verificación 2C-b (2026-12-02)

La rebanada 2C-b se verificó en la rama `feat/issue-187-map-v4-import`
(apilada sobre `feat/issue-185-map-v4-export`) y **no cambia la decisión**:

- El staging acepta manifiesto y mundo v4 con `WorldTransfer`; un paquete
  manifiesto 3 + mundo 4 se rechaza con `TRANSFER_MANIFEST_INVALID`; checksums,
  límites, allowlist y v1/v2/v3 siguen igual.
- El plan acepta v1–v4 con `AnyMapDocument`, exige `bounds: null` en v4, cuenta
  elementos con `countMapDocumentElements` y remapea operaciones con
  `remapMapDocumentV4` sin mutar el origen; el plan se escribe compacto si hay
  v4 y respeta 512 MiB.
- Un paquete v4 exportado con 2C-a se importa como mundo nuevo y conserva
  documento, canvas, seis capas, operaciones, semillas, anotaciones, estilo,
  `bounds: null`, miniatura y assets. Un fallo no deja mundo, staging ni assets
  parciales. Los mapas v4 aparecen en la lista y quedan **no editables** hasta el
  editor raster; v3 no se convierte.
- **QA: PASS** (2026-12-02): 126 pruebas unitarias de transferencia y 72 de
  integración en verde; typecheck, lint y build OK. **Seguridad: PASS con 0 HIGH
  y 0 MEDIUM**, 3 LOW aceptados.
- **Sin SQL, UI nueva, editor raster ni conversión**: `0010_maps` y
  `user_version` 11 intactas; sin dependencias nuevas. Manual §4.6 y
  `CHANGELOG.md` se actualizan porque la importación v4 es visible.
