# ADR 0039 — Documento de mapa v4: canvas, capas y operaciones deterministas

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-12-02
- **Fecha del documento:** 2026-12-02
- **Enmienda:** 2026-12-03 (#191), orden Z editable — ver «Enmienda (2026-12-03, #191)»
- **Issue:** #171 (rebanada 1/2, épica #160)
- **Decisiones del registro:** D-063
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0036, ADR 0038, #160, #161

## Contexto

El [ADR 0038](0038-motor-lienzo-raster.md) (D-062) fijó el motor del futuro
editor raster (WebGL2 nativo), el **documento determinista** como fuente de
verdad y los límites del MVP: 6 capas, 5.000 trazos, 10.000 sellos, 2048 px y
8 MiB. No definió la forma concreta del documento v4 ni su validación.

El producto vigente sigue siendo el **editor vectorial v3** (ADR 0034, 0035 y
0036): MapLibre 6.19.0, Terra Draw 1.40.0 y el documento `world-craft-map` v3
con `label` por feature y fondo raster en el estilo. La épica #160 abre la fase
v4 y #171 la divide en dos rebanadas. La primera cierra el **dominio puro** del
documento v4 en `src/shared/maps/`: forma, canvas, capas, operaciones, límites,
errores, determinismo y geometría derivada. La segunda (persistencia y
compatibilidad) conectará servicio, worker, autoguardado, transferencia,
exportación y conversión.

Sin un contrato común, el futuro editor raster podría guardar el `bbox`, mezclar
tipos de operación en capas arbitrarias, aceptar canvas no medidos o depender de
un PRNG distinto en cada motor. Ese conjunto rompería el replay determinista, el
deshacer por rectángulo sucio y la portabilidad que exige el ADR 0038.

Este ADR fija el **formato v4 de la rebanada 1**. **No declara implementados**
el editor raster de producto, la persistencia v4, el autoguardado, la
transferencia, la exportación ni la conversión v3→v4.

## Decisión

1. **Formato `world-craft-map` v4 como JSON plano y autocontenido.** El
   documento se valida con un esquema Zod estricto y vive en un módulo nuevo,
   `src/shared/maps/document-v4.ts`, que **no importa el documento v3, el
   prototipo del spike ni Electron/Node/React**. Lo compartirán el proceso
   principal, el worker de transferencia y el renderer.

   ```json
   {
     "format": "world-craft-map",
     "version": 4,
     "canvas": {
       "width": 2048,
       "height": 1152,
       "background": "#fbfaf7",
       "metersPerPixel": 1
     },
     "layers": [
       { "id": "terrain", "visible": true, "locked": false, "opacity": 1 },
       { "id": "water", "visible": true, "locked": false, "opacity": 1 },
       { "id": "relief", "visible": true, "locked": false, "opacity": 1 },
       { "id": "vegetation", "visible": true, "locked": false, "opacity": 1 },
       { "id": "routes", "visible": true, "locked": false, "opacity": 1 },
       { "id": "annotations", "visible": true, "locked": false, "opacity": 1 }
     ],
     "operations": []
   }
   ```

   - El nombre del mapa, su identificador y su ciclo de vida siguen en la tabla
     `maps`; el documento v4 no los duplica.
   - `format` y `version` son literales: cualquier otro valor se rechaza.
   - No hay campos desconocidos: el esquema usa objetos estrictos.

2. **Canvas único de 2048×1152, fondo opaco y escala en metros por píxel.**
   - `width` y `height` son literales del único preset publicado
     (`MAP_DOCUMENT_V4_CANVAS_PRESET`); 4096 y 3072 devuelven
     `MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS`. El ADR 0038 dejó 4096 fuera del MVP
     por memoria y coste, y 3072 no se midió.
   - `background` es un color `#rrggbb` en minúsculas y por defecto `#fbfaf7`.
   - `metersPerPixel` es finito, mayor que cero y se normaliza a 6 decimales;
     por defecto vale 1. No tiene tope superior, pero el redondeo comprueba que
     no desborde a infinito. **Es contenido del documento, no un token de tema.**

3. **Seis capas canónicas, cada una exactamente una vez; el orden del array es
   el orden Z.** El array tiene exactamente 6 elementos, con las seis IDs
   canónicas sin duplicar ni omitir, en **cualquier permutación**:

   | # | `layerId` | Contenido | Operación admitida |
   |---|---|---|---|
   | 1 | `terrain` | terreno | `brush` |
   | 2 | `water` | agua | `brush` |
   | 3 | `relief` | relieve | `stamp` de montaña |
   | 4 | `vegetation` | vegetación | `stamp` de bosque |
   | 5 | `routes` | caminos | `path` |
   | 6 | `annotations` | anotaciones | `label` |

   El orden de la tabla es el **orden canónico por defecto** de un documento
   nuevo, no una obligación del contrato. Cada capa declara `visible`, `locked` y
   `opacity` entre 0 y 1 (3 decimales). No se admiten capas extra, ausentes,
   duplicadas ni con el identificador cambiado.

4. **Operaciones planas y deterministas, cada tipo cerrado a su capa.** Toda
   operación comparte `id` opaco único, `layerId` y `seed` de 32 bits; el `id`
   cumple `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` y no se repite en el documento.

   | Tipo | Capa | Campos propios |
   |---|---|---|
   | `brush` | `terrain` o `water` | `points` 1–4.096, `size` 0,5–1.024, `opacity` 0–1, `roughness` 0–1, `density` 0,1–1, `color` `#rrggbb`, `variant` 0–7 |
   | `stamp` | `relief` (montaña) o `vegetation` (bosque) | `stamp` `forest`/`mountain`, `x`, `y`, `size` 1–4.096, `rotation` `[0, 2π)`, `variant` 0–7 |
   | `path` | `routes` | `points` 1–4.096, `width` 0,5–512, `color` `#rrggbb`, `rank` `primary`/`secondary` |
   | `label` | `annotations` | `text` 1–240 normalizado, `x`, `y`, `size` 1–512, `color` `#rrggbb`, `role` `label`/`icon`, `halo` `#rrggbb` o `null` |

   - Las coordenadas de puntos, sellos y anotaciones están dentro del canvas
     (0–2048 en X y 0–1152 en Y) y se normalizan a 3 decimales. Fuera del canvas
     se rechaza; el editor acotará, no el validador.
   - Los sellos son procedurales: `forest` solo puede vivir en `vegetation` y
     `mountain` solo en `relief`. La capa no es libre, es parte del contrato.
   - Las anotaciones son objetos de texto plano editables; **nunca** se
     interpretan como HTML y el render deberá escapar o usar `textContent`.
   - La etiqueta no guarda píxeles ni un identificador de fuente: guarda texto,
     posición, tamaño, color, rol y halo.

5. **Límites explícitos y errores estables; nunca se recorta en silencio.**

   | Límite | Valor | Dónde se comprueba |
   |---|---|---|
   | Capas | 6 canónicas, cada una exactamente una vez (cualquier orden) | Esquema y refinamiento canónico |
   | Trazos (`brush`) | 5.000 | Preflight antes de Zod |
   | Sellos (`stamp`) | 10.000 | Preflight antes de Zod |
   | Operaciones totales | 20.000 | Preflight y esquema |
   | Puntos por operación | 4.096 | Esquema |
   | Texto de anotación | 240 caracteres | Esquema, tras normalizar |
   | Identificador | 64 caracteres | Esquema |
   | Documento compacto | 8 MiB | Tras normalizar y serializar |
   | Texto JSON de entrada | 64 MiB | Antes de `JSON.parse` |

   El techo de **64 MiB** acota el texto crudo, porque la serialización legible
   de un documento compacto válido pesa varias veces más; el límite real del
   documento sigue siendo **8 MiB** sobre el JSON compacto ya normalizado. Los
   códigos de rechazo son estables y llevan `path` opcional:

   - `MAP_DOCUMENT_V4_INVALID`
   - `MAP_DOCUMENT_V4_INVALID_JSON`
   - `MAP_DOCUMENT_V4_TOO_LARGE`
   - `MAP_DOCUMENT_V4_UNSUPPORTED_VERSION`
   - `MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS`
   - `MAP_DOCUMENT_V4_TOO_MANY_OPERATIONS`
   - `MAP_DOCUMENT_V4_TOO_MANY_STROKES`
   - `MAP_DOCUMENT_V4_TOO_MANY_STAMPS`

   El preflight detecta versión futura, canvas no soportado, exceso de
   operaciones, trazos o sellos y capa incompatible **antes** de validar el
   documento completo; después Zod aplica la forma estricta.

6. **Normalización estable e idempotente.** Validar dos veces el mismo
   documento devuelve exactamente el mismo valor:

   - Coordenadas y medidas a **3 decimales**; `rotation` a **6 decimales** y
     dentro de `[0, 2π)`, con `2π` envuelto a `0`.
   - `metersPerPixel` a 6 decimales, finito y positivo.
   - Colores hexadecimales en minúsculas.
   - Texto de anotación: caracteres de control y espacios colapsados y
     recortados; longitud 1–240 tras la normalización.
   - Los ceros negativos se convierten en `0` para que el round-trip sea estable.

7. **Determinismo compartido por los dos motores.** `deterministic.ts` es puro y
   no depende del DOM, Canvas, WebGL ni Electron:

   - `createMapRandom` implementa **Mulberry32** a partir de la `seed` de 32
     bits de cada operación; `hashMapString` deriva semillas con FNV-1a de 32
     bits.
   - `mapBrushDabs` decide los dabs de un trazo sin conocer el motor: el
     espaciado parte del radio y se divide por `density`, con un tope de **512
     dabs** por operación; `roughness` desplaza el centro y varía radio y alfa.
     El primer y el último dab son exactos, sin jitter.
   - La garantía de igualdad es **para la misma build**: los cálculos usan
     `Math.hypot`/`Math.sqrt` y pueden diferir en el último bit entre motores
     JavaScript. Donde importa, las pruebas usan tolerancia `1e-9`.

8. **El `bbox` se deriva en memoria y nunca se serializa.** `geometry-v4.ts`
   calcula el rectángulo de cada operación a partir de sus puntos, tamaño,
   rotación y rol:

   - `brush`: puntos más el radio del pincel y el margen de rugosidad.
   - `stamp`: cuadrado rotado más 1 px de antialias.
   - `path`: puntos más `width / 2` por el límite de inglete y 1 px.
   - `label`: caja aproximada por tamaño, longitud y rol, más el halo si lo
     lleva y 1 px de antialias.

   El esquema estricto rechaza cualquier `bbox` guardado. Las funciones
   (`pointsBoundsV4`, `expandBoundsV4`, `unionBoundsV4`, `rotatePointV4`,
   `rotatedSquareBoundsV4`, `operationBoundsV4` y `operationsBoundsV4`)
   alimentarán el índice espacial, el deshacer por rectángulo sucio y la
   exportación sin duplicar estado en el JSON.

9. **Compatibilidad y versiones sin tocar v3.**
   - `validateMapDocumentV4` es la puerta de **escritura** y
     `parseMapDocumentV4` la de **lectura**; ambas aceptan solo v4 y nunca
     migran versiones anteriores: un documento v3 devuelve
     `MAP_DOCUMENT_V4_INVALID` y uno v5 o superior
     `MAP_DOCUMENT_V4_UNSUPPORTED_VERSION`.
   - `readMapDocumentVersion` devuelve `1`, `2`, `3`, `4` o `null` sin validar
     el resto y es el **puente para la rebanada 2**, que elegirá el validador
     v3 o v4 antes de leer.
   - `serializeMapDocumentV4` escribe JSON legible estable y
     `serializeMapDocumentV4Compact` mide el tamaño mínimo real.
   - **No hay migración SQL:** `0010_maps` y `user_version` 11 quedan intactas.
   - **Los mapas v3 no se reescriben ni se convierten** en esta rebanada; la
     conversión v3→v4 exigirá copia previa, preservación y su propio ADR.

10. **Alcance de la rebanada 1/2 y no objetivos.** Se entregan solo tres
    módulos puros en `src/shared/maps/` (`document-v4.ts`, `deterministic.ts` y
    `geometry-v4.ts`) y sus pruebas unitarias. **No hay** servicio,
    repositorio, IPC, SQL, autoguardado, UI, exportación, transferencia ni
    conversión; tampoco cambia ningún archivo de v3. Hasta que la rebanada 2
    conecte la persistencia, **v4 no se puede crear, guardar, exportar ni
    abrir desde la aplicación**.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Extender `document.ts` v3 con una rama v4** | Contamina el contrato v3, obliga al módulo de producto a conocer operaciones raster y arriesga los mapas existentes. Un módulo autocontenido deja v3 intacto y permite retirar el prototipo del spike (#168) sin arrastrarlo. |
| **Serializar el `bbox` por operación** | Duplica estado derivado, se desincroniza al editar puntos y crece el documento. Se deriva en memoria con `geometry-v4.ts` y el esquema estricto rechaza el campo. |
| **Guardar píxeles o el raster por capa como fuente** | Ya descartado en el ADR 0038: documento grande, opaco, no portable y sin replay determinista. Las operaciones son la fuente de verdad y el raster será caché. |
| **Mantener 3072 y 4096 en el dominio v4** | 4096 queda fuera del MVP de 0038 por el pico de proceso y el coste; 3072 nunca se midió. El único preset es 2048×1152 y el resto devuelve `MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS`. |
| **Permitir cualquier capa para cualquier operación** | Una operación en la capa equivocada rompe el orden Z, la exportación por capas y la lectura del documento. Cada tipo está cerrado a su capa y el preflight lo comprueba antes de Zod. |
| **Guardar el orden Z en un campo aparte o subir la versión** | Un campo nuevo duplicaría el orden del array y podría desincronizarse; una versión nueva invalidaría los documentos v4 existentes y exigiría migración. El orden ya es el del array `layers`, así que basta con admitir permutaciones de las seis IDs sin migración SQL. |
| **Migrar v3→v4 en esta rebanada** | El documento v3 son features GeoJSON con etiquetas y el v4 son operaciones raster; no hay equivalencia automática. La conversión exige copia previa, preservación y su propio ADR; además el producto v3 debe seguir funcionando. |
| **Usar `Math.random` o `crypto` para el jitter** | No es reproducible entre sesiones ni entre motores. Mulberry32 con semilla de 32 bits por operación es pequeño, rápido y estable, y se comparte con la exportación. |
| **Reutilizar las etiquetas v3 o el esquema de estilo** | La etiqueta v4 es un campo de operación plana, no una feature GeoJSON, y los colores son contenido raster, no roles de tema. Forzar el contrato v3 mezclaría dos modelos de documento. |
| **Aceptar un techo de entrada igual a 8 MiB** | Un documento compacto válido puede pesar varias veces más al serializarse con indentación. El techo de 64 MiB cubre la lectura legible y la medición real de 8 MiB se hace sobre el compacto normalizado. |

## Consecuencias

### Positivas

- El dominio v4 tiene un contrato cerrado y compartido por main, worker y
  renderer, sin depender de Electron ni del prototipo del spike.
- Los límites de 0038 quedan expresados en código con errores estables y
  verificables; no se recorta contenido en silencio.
- El `bbox` derivado y el PRNG con semilla permiten replay determinista,
  deshacer por rectángulo sucio y exportación coherente sin guardar estado
  redundante.
- La validación es idempotente y el round-trip es estable, lo que simplifica
  autoguardado, duplicado y comparación de documentos en la rebanada 2.
- El **orden Z es editable** sin cambiar la versión: cualquier permutación de las
  seis IDs canónicas es válida y el orden canónico queda como valor por defecto.
  Los documentos v4 existentes siguen siendo válidos y no hay migración SQL.
- **v3 no cambia**: ni el documento, ni el estilo, ni `0010_maps`, ni
  `user_version` 11; los mapas existentes se siguen abriendo igual.
- No se añaden dependencias, servicios, red ni telemetría; el módulo funciona
  sin conexión.

### Negativas y riesgos

- **La pintura v4 sigue pendiente**: desde #190 y #191 un mapa v4 se crea, abre,
  ajusta sus capas y escala, mide y guarda con autoguardado, pero todavía no se
  pinta ni se convierte desde v3.
- Hay dos contratos de documento conviviendo (v3 y v4);
  `readMapDocumentVersion` es el puente que usa la persistencia desde la
  rebanada 2B.
- El PRNG y el normalizador de texto se duplican respecto al prototipo del
  spike, que se retirará con #168; una divergencia futura exige pruebas de
  regresión.
- El determinismo está garantizado **solo en la misma build**: trigonometría y
  raíces pueden diferir en el último bit entre motores. La exportación y el
  render deberán tolerar `1e-9`.
- El techo de 64 MiB se aplica al texto crudo y el parseo completo ocurre antes
  de medir el compacto de 8 MiB (MEDIUM de seguridad aceptado); la rebanada 2
  debe aplicar `stat` antes de leer, preflight de capas y estimación de bytes en
  worker.
- El texto de anotación admite HTML y bidireccionalidad como texto plano; el
  módulo no lo renderiza, pero el futuro render y SVG deben escapar siempre.
- `metersPerPixel` no tiene tope superior; QA cerró el caso de infinito por
  redondeo, pero no se promete una escala realista sin validación del editor.
- La conversión v3→v4 no existe: un mapa v3 no se convierte ni se reescribe y
  no hay plan de migración hasta su ADR.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios: no hay UI, layout ni textos visibles; el módulo es puro y no monta nada. El producto v3 sigue con su ventana y su editor. |
| Temas (Claro/Oscuro) | Sin cambios de interfaz. Los colores del documento son contenido raster (`#rrggbb`), no tokens de tema; cambiar de tema no debe reescribir el documento. |
| Accesibilidad | Sin superficie nueva. Las anotaciones seguirán siendo texto editable y la futura UI deberá usar `textContent`/escape, foco visible y `aria-live` cuando exista el editor. |
| Seguridad y privacidad | Módulo puro en `src/shared`: solo Zod y tipos locales; sin Electron, Node, `fs`, red, DOM, `eval`, `Function`, `Math.random` ni `process`. Esquema estricto, IDs acotados, errores solo con `code`/`path` y techo de entrada. El MEDIUM de 64 MiB se mitiga en la rebanada 2. |
| Datos y preservación | **Sin migración SQL**; `0010_maps` y `user_version` 11 intactas. Los documentos v3 no se reescriben ni se convierten y **no hay persistencia v4**. Copias, papelera y restauración no cambian. |
| Coste | 0 €/mes: ninguna dependencia nueva (Zod ya está fijado), ningún servicio, cuenta, red ni telemetría. |
| Portabilidad de datos | El documento v4 es JSON abierto y determinista, pero todavía no se exporta, importa ni transfiere; el formato portable v4 se definirá con la persistencia. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Servicio remoto, base de datos o cuenta | No aplica: el dominio es puro y local | Sin red, sin cuentas y sin telemetría | — |
| Almacenamiento del documento v4 | Espacio local del usuario; sin cuota de nube | Límites de 8 MiB compactos, 20.000 operaciones y validación previa a guardar | Rebanada 2 |
| Memoria y CPU al parsear un JSON grande | Techo de 64 MiB de entrada y parseo antes de medir | Preflight barato, `stat` antes de leer y worker en la rebanada 2 | Rebanada 2 |
| Dependencia de Zod | Ya fijada en el stack; licencia MIT | Sin versión nueva ni librería adicional | — |
| Documento que crece con nuevas funciones | 8 MiB y 20.000 operaciones | Medir el documento combinado y subir el límite solo con un ADR nuevo | v4 |
| Divergencia de determinismo entre motores | Último bit de trigonometría | Pruebas con tolerancia `1e-9` y garantía limitada a la misma build | Rebanada 2 |

## Plan de revisión

- La **rebanada 2 de #171** reabre esta decisión para conectar persistencia y
  compatibilidad: servicio/repositorio que eligen validador con
  `readMapDocumentVersion`, autoguardado, duplicado con remapeo, transferencia,
  exportación y preservación. Debe aplicar el MEDIUM de seguridad: techo de
  64 MiB en worker, `stat` antes de leer y preflight de capas con estimación de
  bytes.
- La **conversión v3→v4** y el **editor raster de producto** no están cubiertos
  por este ADR. El editor llegó en #190 y #191 (shell, capas, escala, medida y
  autoguardado); la conversión exigirá su propia issue, copia previa y un ADR
  nuevo. Los mapas v3 no se reescriben ni se convierten mientras tanto.
- Cualquier cambio en la forma del documento, en el preset de canvas, en los
  límites, en la normalización o en el determinismo exige un **ADR nuevo** o una
  **enmienda fechada y aprobada con su issue**; este ADR no se reescribe en
  silencio ni cambia una decisión sin dejar rastro.
- Abrir 3072 o 4096 exige la medición pendiente del ADR 0038 y una revisión de
  los límites de memoria y coste.
- La decisión se reabre si la rebanada 2 descubre que el contrato no cubre el
  autoguardado, la transferencia o la exportación sin duplicar estado, o si la
  preservación de datos no cumple la Definition of Done.

## Referencias

- Issue: #171, épica #160; spike previo: #161; retirada del prototipo: #168.
- Task file y plan aprobado:
  [`tasks/task-issue-171.json`](../../tasks/task-issue-171.json).
- Código de esta rebanada: `src/shared/maps/document-v4.ts`,
  `src/shared/maps/deterministic.ts` y `src/shared/maps/geometry-v4.ts`.
- Pruebas: `tests/unit/maps/document-v4.test.ts`,
  `tests/unit/maps/deterministic.test.ts` y
  `tests/unit/maps/geometry-v4.test.ts`.
- [`docs/adr/0038-motor-lienzo-raster.md`](0038-motor-lienzo-raster.md), D-062:
  motor raster, documento determinista y límites del MVP que este ADR concreta
  sin supersederlo.
- [`docs/adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md`](0036-documento-estilo-mapa-v3-etiquetas-raster.md),
  D-060: documento v3, etiquetas, fondo raster y límite de 8 MiB que v4
  reutiliza como referencia y no modifica.
- [`docs/adr/0034-editor-mapas-m2-02.md`](0034-editor-mapas-m2-02.md) y
  [`docs/adr/0035-documento-estilo-mapa-v2.md`](0035-documento-estilo-mapa-v2.md):
  producto vectorial vigente mientras v4 no exista.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-063.
- [`docs/arquitectura.md`](../arquitectura.md), §2.23.

## Nota de verificación (2026-12-02)

La verificación de la rebanada 1/2 se hizo en la rama
`feat/issue-171-map-document-v4` y **no cambia la decisión**:

- `document-v4.ts`, `deterministic.ts` y `geometry-v4.ts` implementan el
  esquema estricto, el canvas único, las seis capas, las cuatro operaciones, los
  límites, los ocho códigos de error, el PRNG Mulberry32, los dabs, el `bbox`
  derivado y `readMapDocumentVersion`.
- **123 pruebas unitarias** de dominio en verde; typecheck, lint, build y
  **1.439** unitarias en verde con `--maxWorkers=1` (el único fallo en paralelo
  es el timeout preexistente de `raster-spike/dataset`, ajeno a esta tarea; ese
  test se retiró el 2026-12-03 en #168).
- **QA: PASS** tras corregir dos ALTOS: escala `1e308`/`Number.MAX_VALUE`
  rechazada con `canvas.metersPerPixel`, y separación del techo de entrada de
  64 MiB frente al límite compacto de 8 MiB (un documento de 36 operaciones ×
  4.096 puntos con compacto de 2,73 MB y pretty de 8,92 MB se lee en ambas
  formas y devuelve el mismo documento).
- **Seguridad: PASS con 0 HIGH**, 1 MEDIUM y 6 LOW aceptados. El MEDIUM es el
  techo de 64 MiB parseado antes de medir el compacto; se mitiga en la rebanada
  2. Sin secretos, credenciales, correos ni rutas personales; sin dependencias
  nuevas.
- **v3 intacto**: no se modificó ningún archivo existente de `src/`, `0010_maps`
  y `user_version` 11 siguen igual, y no hay servicio, IPC, SQL, UI,
  exportación, transferencia ni conversión.
- Manual y `CHANGELOG.md` quedan como **no aplica** porque v4 todavía no es
  visible ni portable; `docs/persistencia.md` y
  `docs/formato-de-exportacion.md` no cambian porque no hay datos ni formato
  nuevo que persistir o exportar.

## Nota de verificación 2A (2026-12-02)

La rebanada 2A de #171 (issue #181) se verificó en la rama
`feat/issue-181-map-v4-version-bridge` y **no cambia la decisión**:

- `src/shared/maps/document-dispatch.ts` implementa el puente v1–v4:
  `parseAnyMapDocument` lee v1, v2 y v3 con el validador v3 (migra a v3) y v4
  sin migrar; `validateAnyMapDocument` solo admite v3 y v4 para escritura;
  `serializeAnyMapDocument{,Compact}` y `countMapDocumentElements` respetan la
  versión (features en v3, operaciones en v4); `anyMapDocumentSchema` es la
  unión discriminada por `version`. v5 o superior y las versiones desconocidas
  devuelven los códigos estables ya publicados.
- `MapDetail`, `MapSaveInput` y `documentError` usan `AnyMapDocument` y
  `AnyMapDocumentErrorCode`; las guardas del preload `isMapDocument` e
  `isMapDetail` aceptan v3/v4 y rechazan v1/v2/v5, y el payload de `maps:save`
  valida la unión v3/v4. El preload sigue sin importar Zod y el main valida la
  entrada.
- El editor v3 solo monta `version === 3` y muestra `invalid` si aparece un v4;
  ningún renderer edita ni guarda v4.
- **QA: PASS** (2026-12-02), con las pruebas de despacho, contratos, preload,
  handlers y edición en verde, además de typecheck, lint y build.
- **Seguridad: PASS con 0 HIGH**, 1 MEDIUM y 4 LOW aceptados. El MEDIUM es el
  parseo profundo del IPC v4 antes de medir los 8 MiB; se mitiga en 2B con un
  preflight de operaciones y puntos.
- **Siguen pendientes** la persistencia y el autoguardado (2B), la transferencia
  y la exportación (2C), la conversión v3→v4 y el editor raster.
  `MapsService.save` sigue rechazando v4 con `INVALID_INPUT` y no declara
  `saved`; `0010_maps`, `user_version` 11, la CSP y las dependencias no cambian.

## Nota de verificación 2B (2026-12-02)

La rebanada 2B de #171 (issue #182) se verificó en la rama
`feat/issue-182-map-v4-persistence` y **no cambia la decisión**. La persistencia
v4 y sus reglas se documentan en el
[ADR 0040](0040-persistencia-documento-mapa-v4.md) (D-064):

- `MapsService.readDocument` despacha v1–v4 con `parseAnyMapDocumentJson`
  (v1/v2→v3, v4 sin migrar) y `create` acepta `documentVersion: 4` con **3 por
  defecto**. Un v4 nace con las seis capas, estilo v3 inerte y `bounds: null`.
- `save` bloquea el cambio de versión (versión efectiva 3 para v1/v2/v3 y 4 para
  v4) con `MAP_DOCUMENT_VERSION_MISMATCH` → `INVALID_INPUT`, **sin consumir
  revisión**; guarda v4 en JSON compacto (8 MiB) y v3 legible; `featureCount`
  cuenta operaciones en v4 y features en v3.
- El duplicado v4 usa `remapMapDocumentV4` (solo IDs de operaciones, origen
  inmutable) y revalida el resultado antes de insertar; el preflight IPC v4
  acota operaciones, trazos, sellos y puntos antes de Zod y mitiga el MEDIUM de
  2A.
- **QA: PASS** (2026-12-02); **seguridad: PASS con 0 HIGH**, 1 MEDIUM y 1 LOW
  corregidos y 4 LOW aceptados.
- **Siguen pendientes** la transferencia y la exportación v4 (2C), el
  autoguardado y el editor raster, y la conversión v3→v4. `0010_maps` y
  `user_version` 11 siguen intactas; manual y `CHANGELOG.md` son `no aplica`.

## Enmienda (2026-12-03, #191)

La rebanada 172B de #172 (issue #191), en la rama
`feat/issue-191-raster-layers`, enmienda **solo la regla de orden de las capas**
del punto 3. **No cambia** el canvas, las operaciones, los límites, la
normalización, los errores ni el determinismo.

- **Motivo.** El editor raster necesita que el usuario pueda **cambiar el orden Z**
  de las seis capas y recuperarlo al reabrir el mapa. El contrato anterior exigía
  el orden fijo `terrain, water, relief, vegetation, routes, annotations`, así que
  guardar el orden elegido habría sido imposible sin cambiar la validación.
- **Decisión.** El array `layers` admite **cualquier permutación de las seis IDs
  canónicas**, cada una exactamente una vez y sin omitir ninguna. El orden del
  array sigue siendo el orden Z (de abajo arriba) y el orden canónico es solo el
  **valor por defecto** de un documento nuevo. Se rechazan IDs extra, ausentes o
  duplicados.
- **Compatibilidad.** Todos los documentos v4 existentes siguen siendo válidos:
  el orden canónico es una permutación admitida. **No hay migración SQL**;
  `0010_maps` y `user_version` 11 quedan intactas. La regla se alinea con D-063 y
  con `src/shared/maps/document-v4.ts`.
- **Alternativa descartada.** No se creó una versión v5 ni un campo de orden
  aparte: un campo duplicaría el orden del array y podría desincronizarse, y una
  versión nueva invalidaría los documentos v4 existentes y exigiría migración. El
  array ya expresa el orden Z, por lo que relajar la validación es suficiente.
