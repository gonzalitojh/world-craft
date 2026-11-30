# ADR 0034 — Editor de mapas M2-02: alcance por fases, documento v1 y persistencia

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-11-28
- **Fecha del documento:** 2026-11-28
- **Issue:** #81 (`M2-02`), con las sub-issues #153 (`M2-02a`), #154
  (`M2-02b`) y #155 (`M2-02c`)
- **Decisiones del registro:** D-058
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0004, ADR 0008, ADR 0016, ADR 0028, ADR 0029, ADR 0031,
  ADR 0032, ADR 0033

## Contexto

El [ADR 0008](0008-maplibre-terra-draw-react-flow-elk.md) eligió MapLibre GL JS y
Terra Draw para los mapas vectoriales, pero dejó la validación en un spike
temprano. El spike M2-01 (#80) cerró con **GO con límites**
([ADR 0033](0033-spike-mapas-m2-01.md)): el motor funciona en Electron con
`file://`, worker local, CSP estricta y sin red; las cinco geometrías, la
selección y la edición de vértices son viables con 500 elementos; y la
exportación GeoJSON, SVG y PNG es útil. El editor de producto, en cambio, no
existe todavía. El spike dejó abiertos la persistencia, las etiquetas SVG, la
política de `Multi*` y agujeros, el dibujo por teclado, la medición de 2.000
elementos y la excepción de antigüedad de `maplibre-gl@6.20.0`.

M2-02 (#81) es una épica **XL** que mezcla migración de datos, dominio,
contratos IPC, editor, herramientas cartográficas, accesibilidad y formato
portable. El usuario aprobó el 2026-11-28 el plan de `task-architect`, que
recomendó dividirla antes de implementar. Sin una decisión común, cada
sub-issue inventaría su propio documento de mapa, sus tablas, sus límites y su
forma de editar, y el resultado no encajaría.

Este ADR registra el plan aprobado y las decisiones de producto y arquitectura
que comparten #153, #154 y #155. **No declara implementado el editor**: fija el
contrato con el que se implementará y se actualizará en cada sub-issue.

## Decisión

1. **La épica #81 se divide en tres sub-issues secuenciales.** #81 queda como
   épica de seguimiento y se cierra cuando las tres estén terminadas. Cada
   sub-issue tiene su task file, su rama, su PR contra `dev`, sus puertas de QA,
   seguridad y documentación y su actualización de manual y changelog cuando el
   cambio sea visible.

   - **A — #153, «Persistencia, CRUD y visor de solo lectura» (`variant: max`).**
     Migración `0010_maps`, tablas, dominio, contratos IPC, CRUD por mundo,
     miniatura, papelera, búsqueda, transferencia portable v3 y un visor de solo
     lectura con MapLibre (pan/zoom, visibilidad de capas, encuadre, teclado y
     ambos temas). Abre primero porque fija el modelo de datos y permite ver
     mapas y exportar el mundo completo antes de habilitar la edición.
   - **B — #154, «Editor base, capas y autoguardado» (`variant: high`).**
     Toolbar, panel de capas, cinco geometrías de dibujo, selección, movimiento,
     edición de vértices, duplicado, borrado, deshacer/rehacer, estilos básicos,
     autoguardado con revisión y exportación/importación GeoJSON, SVG y PNG.
     Convierte el visor de A en editor de producto.
   - **C — #155, «Etiquetas, herramientas avanzadas y exportación
     cartográfica» (`variant: high`).** Etiquetas, snap, alineación, medida,
     escala, leyenda, fondo raster georreferenciado, teclado AA mínimo, política
     de `Multi*`/agujeros, medición de 2.000 elementos y exportación a extensión
     completa.

   Las sub-issues no se solapan: B no promete etiquetas ni fondo raster, y C no
   reabre el modelo de persistencia salvo que la medición o la accesibilidad
   obliguen a un cambio, que se documentará.

2. **El mapa se guarda en tres JSON validados con Zod; el documento v1 es la
   fuente de verdad.** El documento se llama `world-craft-map`, versión 1, no
   contiene HTML ni referencias remotas y su forma es:

   - **Capas ordenadas en un array.** El orden del array es el orden Z; no hay
     un campo `zIndex` separado que pueda contradecirlo.
   - **Features planas con `layerId`.** Cada feature referencia su capa por ID;
     las capas no anidan features. Esto simplifica la selección, el filtrado por
     capa y el remapeo de IDs.
   - **IDs estables y opacos.** Capas y features conservan su ID entre guardados;
     duplicar un mapa o una capa remapea los IDs de forma determinista para que
     no colisionen.
   - **Solo `Point`, `LineString` y `Polygon`.** El rectángulo y el círculo de
     Terra Draw se dibujan como herramientas, pero al confirmarse se guardan
     como `Polygon`; el documento no guarda geometrías de edición.

   El estilo se llama `world-craft-map-style`, versión 1; los colores son nulos
   por defecto y se resuelven con tokens del tema Claro u Oscuro, de modo que
   cambiar de tema no reescribe el documento ni recrea el mapa. `bounds` es el
   tercer JSON y guarda el viewport del visor, no el bounding box de las
   features, para reabrir el mapa en el mismo encuadre.

3. **La persistencia usa una tabla `maps` con concurrencia optimista y recuento
   denormalizado.**

   - La migración `0010_maps` crea `maps` con `document`, `style`, `bounds`,
     `thumbnail_asset_id`, `revision`, `feature_count`, marcas de tiempo y
     `deleted_at`.
   - `revision` es la base de la concurrencia optimista: cada guardado envía la
     revisión leída y, si no coincide, se devuelve un conflicto sin sobrescribir.
   - `feature_count` es un dato denormalizado para listados y avisos; el servicio
     lo recalcula al guardar y no sustituye la validación del documento.
   - `map_entity_links` **se difiere a #82**. No se crea una tabla vacía sin
     consumidor: los vínculos entre features y fichas llegan con los marcadores
     y su interfaz.
   - Límites por documento: **8 MiB**, **64 capas**, **2.000 features** y
     **10.000 vértices por feature**. La importación GeoJSON añade su propio
     límite: **5 MiB y 2.000 features** por lote. Superar un límite se rechaza
     con un error tipado y no deja escrituras parciales.

4. **MapLibre pinta y Terra Draw solo edita la feature activa.** MapLibre
   renderiza todas las features confirmadas del documento. Terra Draw no es el
   store de todas las features: al seleccionar una, se carga en su modo de
   edición; al confirmar o cancelar, se vuelca al documento y se libera. El
   documento sigue siendo la única fuente de verdad, de modo que el
   deshacer/rehacer, el autoguardado y la exportación no dependen de un estado
   paralelo.

   - **Autoguardado con revisión:** se serializa el documento con debounce y se
     guarda con `baseRevision`; un conflicto se muestra y no se pisa el cambio
     ajeno.
   - **Exportación con diálogo nativo en el proceso principal.** El renderer
     envía el tipo y los bytes; el proceso principal abre el diálogo, valida,
     escribe y no devuelve rutas al renderer. Las exportaciones no se acumulan
     en `userData` como en el laboratorio.
   - **Importación GeoJSON atómica.** Se valida el lote completo (tamaño,
     features, coordenadas, propiedades y geometrías) antes de tocar el
     documento; si una feature falla, no se aplica ninguna. Se remapean IDs y no
     se inyecta HTML.
   - **Miniatura:** se captura con una acción explícita del visor, se valida y se
     re-codifica como asset `kind: 'map'`; no se genera un archivo por cada
     guardado.

5. **El alcance avanzado se concentra en C y los límites se declaran sin
   prometer de más.**

   - **Etiquetas y fondo raster** se implementan en C. El SVG de B sigue sin
     etiquetas y el manual lo declara; el fondo raster se carga desde un asset
     local y se georreferencia con `bounds`, sin tiles ni servicios remotos.
   - **`Multi*` se aplana con aviso** al importar o al convertir; **los agujeros
     se conservan como solo lectura** en C: se renderizan y se exportan, pero no
     se editan vértice a vértice. **`GeometryCollection` se rechaza** con un
     mensaje claro.
   - **Rendimiento:** 500 elementos es la garantía validada por el spike; 2.000
     se mide en C y, si no cumple, el límite se rebaja y se documenta. No se
     promete 2.000 antes de medirlo.
   - **Teclado AA mínimo en C:** seleccionar, inspeccionar, mover con pasos,
     editar coordenadas y añadir un punto. El dibujo complejo con ratón queda
     como limitación documentada. A incluye el teclado básico del visor
     (pan/zoom, capas y encuadre).
   - **Sin ítem global «Mapas» en el rail.** Los mapas pertenecen a un mundo y
     se abren desde su navegación; una lista global mezclaría mundos y
     duplicaría búsqueda y papelera.

6. **La versión de MapLibre se decide al abrir A.** Se evalúa `maplibre-gl@6.19.0`
   con la suite del spike y `verify:build`. Si siguen verdes, se baja a
   `6.19.0` y se retira la exclusión de antigüedad de `pnpm-workspace.yaml`; si
   no, se mantiene `6.20.0` con el riesgo MEDIUM documentado. No se baja a
   ciegas ni se mantiene por inercia.

7. **El laboratorio `maps-spike` se retira al final de B.** Cuando el producto
   cubra la exportación GeoJSON, SVG y PNG, se eliminan la ruta
   `#/internal/maps-spike`, su página, sus estilos, su canal IPC, su entrada en
   la allowlist y sus pruebas. No quedan dos superficies de mapas ni un canal de
   laboratorio en producción.

8. **Migración y transferencia portable.** La migración `0010_maps` se aplica
   sobre una base v10 con datos; el runner crea una copia `pre-migration`
   verificable, la ejecuta en una transacción, comprueba `foreign_key_check` y
   deja `user_version` 11. Crea `maps`, sus índices y `CHECK` de JSON, nombre y
   revisión; crea la vista `search_map_documents` y sus triggers FTS; y
   **reemplaza el trigger `worlds_search_deleted_au`** para que borrar o
   restaurar un mundo actualice también los documentos de mapa del índice.
   Incluye rollback de referencia, prueba de preservación columna a columna y
   arranque en modo seguro si falla.

   `TRANSFER_FORMAT_VERSION` pasa a **3**: `world.json` incluye los mapas
   (documento, estilo, bounds, revisión y referencia a la miniatura) y el ZIP
   incorpora los assets `map` de las miniaturas. La importación sigue aceptando
   paquetes v1 y v2, normaliza y remapea IDs; los paquetes v3 no se pueden
   importar en versiones anteriores de la aplicación y esa limitación se
   documenta.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **No dividir #81 y entregar el editor completo en una sola issue** | La épica mezcla migración, dominio, IPC, editor, accesibilidad, formato y herramientas cartográficas. Una sola PR haría imposible revisar datos y UI por separado, retrasaría la persistencia y el visor hasta el final y multiplicaría el riesgo de conflicto y de regresión. |
| **Dos bloques: A+B juntos y C aparte** | A (persistencia, CRUD y visor) ya es valiosa y verificable por sí sola; unirla a B convertiría la primera entrega en una issue XL con migración y editor a la vez. Tres pasos permiten cerrar el modelo de datos y el visor antes de habilitar la edición. |
| **Editor SVG propio en lugar de MapLibre + Terra Draw** | Es el plan B del ADR 0033 y no se activa. Exigiría pan/zoom, dibujo, selección, edición y geometría desde cero, con más coste y más riesgo que un motor ya validado en Electron. Solo se reabre si falla el motor, la CSP/worker, WebGL2, el rendimiento o la calidad SVG, y con un ADR nuevo. |
| **Mantener Terra Draw como store de todas las features** | Duplicaría el estado: el documento y el store de Terra Draw podrían divergir, el deshacer/rehacer tendría que coordinar dos fuentes y el autoguardado no sabría cuál serializar. Cargar solo la feature activa mantiene una única fuente de verdad y un render más predecible. |
| **Crear `map_entity_links` ahora, aunque #82 no exista** | Una tabla vacía sin consumidor añade migración, contratos y pruebas sin comportamiento visible. Los vínculos feature-ficha llegan con los marcadores de #82, que definirán su semántica y su UI. |
| **Prometer 2.000 features sin medirlas** | El spike solo validó 500. El límite de importación de 2.000 es una cota de entrada, no una garantía de 60 fps. Prometerlo sin medición rompería la Definition of Done y el manual; se mide en C y se rebaja si hace falta. |
| **Implementar el fondo raster en B** | Requiere georreferenciación, carga segura de imágenes, assets y fidelidad de exportación. B ya concentra el editor base y la exportación; adelantarlo mezclaría el alcance y retrasaría el editor. C lo implementa con el resto de la capa cartográfica. |

## Consecuencias

### Positivas

- Cada sub-issue entrega valor verificable y se puede revisar, documentar y
  publicar por separado; A deja mapas persistidos, buscables, visibles y
  viajando en la exportación del mundo antes de abrir la edición.
- El documento v1 con capas ordenadas y features planas es fácil de validar,
  exportar y remapear; el orden Z no se duplica.
- La concurrencia optimista evita pérdidas silenciosas cuando el autoguardado
  coincide con otra escritura.
- MapLibre y Terra Draw tienen responsabilidades separadas: render y edición de
  la feature activa. El documento manda y el deshacer/rehacer es coherente.
- La importación atómica y los límites explícitos impiden dejar un mapa a medias
  o aceptar paquetes desmedidos.
- La transferencia v3 conserva mapas y miniaturas y mantiene la lectura de v1 y
  v2, sin romper los paquetes existentes.
- Los temas Claro y Oscuro se resuelven con tokens, no con colores guardados por
  el usuario, y el cambio de tema no reescribe datos.
- El coste sigue en 0 €/mes: no hay tiles, cuentas ni servicios de mapas.

### Negativas y riesgos

- Tres sub-issues añaden coordinación, tres ciclos de QA y seguridad y tres
  actualizaciones de manual y changelog.
- Durante A y B conviven el visor/editor de producto y el laboratorio interno
  hasta que B lo retire; hay que evitar que el laboratorio aparezca en
  navegación, paleta o manual.
- El SVG de B no lleva etiquetas y el fondo raster no llega hasta C: B no es
  todavía una salida cartográfica completa y el manual debe decirlo.
- `Multi*` pierde su identidad al aplanarse y los agujeros no se editan; son
  límites funcionales declarados, no fallos silenciosos.
- 2.000 features no están garantizadas; si C no las mide o no cumple, el límite
  baja y el producto debe comunicarlo.
- Los límites de 8 MiB, 64 capas, 2.000 features y 10.000 vértices por feature
  pueden quedarse cortos para mapas muy densos; se revisan con la medición y con
  el uso real.
- La migración sustituye un trigger de búsqueda existente y crea una vista y
  triggers nuevos; un error dejaría el índice incoherente. Se mitiga con copia
  previa, transacción, pruebas de preservación y rollback documentado.
- La miniatura añade un asset `kind: 'map'` y sus referencias; hay que cubrir la
  purga de huérfanos y la exportación.
- La exclusión de antigüedad de `maplibre-gl@6.20.0` sigue siendo un riesgo
  MEDIUM si la bajada a `6.19.0` no pasa la revalidación.
- Los paquetes v3 no se pueden importar en versiones anteriores; la
  compatibilidad es hacia atrás en lectura (v1/v2 se siguen leyendo), pero no
  hacia delante (una versión anterior no lee v3).

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Editor y visor para 1024, 1280 y 1600 px, sin scroll horizontal de página; el lienzo ocupa el espacio disponible y los paneles se adaptan. Diálogos nativos de apertura y guardado en el proceso principal; sin rutas en el renderer. |
| Temas (Claro/Oscuro) | Estilos de mapa, capas, selección y exportación con tokens en ambos temas; los colores nulos del estilo v1 se resuelven con el tema activo. Cambiar de tema no recrea el mapa ni reescribe el documento. Contraste AA y sin elementos invisibles. |
| Accesibilidad | A entrega el visor navegable por teclado (pan/zoom, capas, encuadre). C añade el mínimo de edición por teclado (seleccionar, inspeccionar, mover, editar coordenadas y añadir punto) y declara el dibujo complejo con ratón como limitación. Foco visible, axe sin errores críticos y `prefers-reduced-motion`. |
| Seguridad y privacidad | Worker local, CSP estricta, sin tiles, glifos, sprites ni estilos remotos; el fondo raster usa assets locales por `wc-asset://`. IPC con allowlist, Zod y remitente confiable; la exportación no expone rutas y la importación es atómica y saneada. Sin telemetría. |
| Datos y preservación | Migración `0010_maps` con copia previa, transacción, `foreign_key_check`, rollback de referencia y `user_version` 11. `revision` evita sobrescrituras; `feature_count` se recalcula. Papelera, búsqueda, miniatura y transferencia v3 conservan los datos; los paquetes v1/v2 se siguen leyendo. |
| Coste | 0 €/mes. MapLibre (BSD-3-Clause), Terra Draw y su adaptador (MIT) ya están fijados y licenciados; no se añaden tiles, cuentas, analítica ni servicios de pago. |
| Portabilidad de datos | El documento es JSON abierto; se exporta e importa GeoJSON, SVG y PNG, y el mundo completo viaja en ZIP v3 con mapas y miniaturas. Sin formatos propietarios ni dependencia de la nube. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Servicio de mapas o tiles remotos | No aplica: el mapa usa un estilo propio y un worker local; no hay tiles, glifos, sprites ni cuentas remotas. | Mantener el estilo y los assets locales; `verify:build` comprueba que no haya URLs remotas. | A/B/C |
| Licencias de MapLibre y Terra Draw | 0 €: BSD-3-Clause y MIT. | Versiones exactas, lockfile, avisos en `THIRD-PARTY-NOTICES.md` y `resources/licenses/`. | A |
| Antigüedad de `maplibre-gl@6.20.0` | Riesgo MEDIUM de cadena de suministro aceptado desde el ADR 0033. | Evaluar `6.19.0` al abrir A con la suite del spike y `verify:build`; si no pasa, mantener 6.20.0 con la exclusión documentada. | A |
| Rendimiento con 2.000 features | Sin medir; 500 es la garantía actual. | Medir en C; si no cumple 60 fps, rebajar el límite y documentarlo en manual y pruebas. | C |
| Fondo raster local | Sin coste de servicio; el límite lo pone el asset local. | Cargar solo assets del mundo por `wc-asset://`, validar tipo y tamaño y acotar el peso en C. | C |
| Crecimiento de la base y del ZIP v3 | Almacenamiento local del usuario; sin cuota de nube. | Límites de documento y assets, miniaturas re-codificadas, exportación bajo demanda y purga de huérfanos. | A/B |
| Dependencia del diálogo nativo del sistema | No tiene coste; depende de Electron y del sistema operativo. | Validar el resultado, cancelar sin efectos y no devolver rutas al renderer. | B |

## Plan de revisión

- **Al abrir A (#153)** se revisa la versión de `maplibre-gl` y se decide la
  bajada a `6.19.0` o el mantenimiento de `6.20.0`. También se validan el
  documento v1, los límites y la migración `0010_maps` antes de escribir el
  dominio.
- **Al cerrar B (#154)** se comprueba que el producto cubre la exportación
  GeoJSON/SVG/PNG y se retira el laboratorio `maps-spike`. Si la exportación o
  el autoguardado obligan a cambiar el contrato del documento, se documenta y se
  decide si hace falta un ADR nuevo.
- **Al cerrar C (#155)** se revisan la medición de 2.000, el teclado AA mínimo,
  la política de `Multi*`/agujeros, las etiquetas, el fondo raster y la
  exportación a extensión completa. Si el esquema del documento cambia de forma
  incompatible, se versiona y se migra; no se edita el v1 en silencio.
- **Un cambio de motor, de CSP/worker, de modelo de datos incompatible, de
  formato portable o de servicio externo exige un ADR nuevo.** Este ADR no se
  edita para cambiar la decisión; se supersede.
- La decisión se reabre si el rendimiento, la accesibilidad o la preservación de
  datos no cumplen la Definition of Done de la sub-issue correspondiente.

## Referencias

- Issues: [#81](https://github.com/gonzalitojh/world-craft/issues/81) (`M2-02`),
  [#153](https://github.com/gonzalitojh/world-craft/issues/153) (`M2-02a`),
  [#154](https://github.com/gonzalitojh/world-craft/issues/154) (`M2-02b`) y
  [#155](https://github.com/gonzalitojh/world-craft/issues/155) (`M2-02c`).
- Task files: [`tasks/task-issue-81.json`](../../tasks/task-issue-81.json),
  [`tasks/task-issue-153.json`](../../tasks/task-issue-153.json),
  [`tasks/task-issue-154.json`](../../tasks/task-issue-154.json) y
  [`tasks/task-issue-155.json`](../../tasks/task-issue-155.json).
- [`docs/adr/0008-maplibre-terra-draw-react-flow-elk.md`](0008-maplibre-terra-draw-react-flow-elk.md),
  D-028: elección del motor.
- [`docs/adr/0033-spike-mapas-m2-01.md`](0033-spike-mapas-m2-01.md), D-057:
  spike con GO y límites que este ADR desarrolla sin superseder.
- [`docs/mapas/spike-m2-01.md`](../mapas/spike-m2-01.md): método, métricas,
  umbrales y límites del spike.
- [`docs/plan-desarrollo.md`](../plan-desarrollo.md), §3.2 D7: decisión de
  MapLibre + Terra Draw y estado del spike.
- [`docs/base-de-datos/esquema.md`](../base-de-datos/esquema.md), §4.8–4.9:
  tablas `maps` y `map_entity_links` previstas; se actualizará con `revision`,
  `feature_count` y los límites al implementar A.
- [`docs/base-de-datos/migraciones.md`](../base-de-datos/migraciones.md),
  [`docs/persistencia.md`](../persistencia.md) y
  [`docs/formato-de-exportacion.md`](../formato-de-exportacion.md): se
  actualizarán al implementar A y la transferencia v3.
- [`docs/arquitectura.md`](../arquitectura.md),
  [`docs/calidad/plan-de-pruebas.md`](../calidad/plan-de-pruebas.md) y
  [`docs/manual-de-usuario.md`](../manual-de-usuario.md): se actualizarán en
  cada sub-issue cuando el cambio sea visible.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-058.
- [`THIRD-PARTY-NOTICES.md`](../../THIRD-PARTY-NOTICES.md) y
  `resources/licenses/`: licencias de MapLibre, Terra Draw y su adaptador.
- Documentación oficial de MapLibre GL JS y Terra Draw consultada el 28/11/2026.

## Nota de seguimiento (2026-11-29)

La fase B (#154) está implementada en la rama `feat/issue-154-map-editor`; el
E2E está completo y **QA da PASS** en la tercera pasada. La puerta de seguridad
sigue pendiente. Esta nota **no cambia** la decisión de este ADR; registra cómo
se ha desarrollado:

- El **documento y el estilo pasan a v2** con `locked` y estilo por capa; el tipo
  `place` pasa a `point`. La migración es de **lectura** y no hay migración SQL:
  `0010_maps` queda intacta. El detalle y las alternativas están en el
  [ADR 0035](0035-documento-estilo-mapa-v2.md), D-059, que **evoluciona** este
  ADR sin supersederlo.
- La **visibilidad de capa se persiste** en el documento, a diferencia del visor
  de #153, y es una operación con historial y autoguardado.
- El **laboratorio `maps-spike` se ha retirado**: ya no existen su ruta, su
  página, sus estilos, su canal IPC, su entrada en la allowlist ni sus pruebas.
- La exportación y la importación de un mapa suelto usan los canales
  `maps:export` y `maps:importGeoJson`; el diálogo nativo vive en el proceso
  principal y el renderer no recibe rutas.
- La **evidencia E2E de #154 está disponible**: suite completa **103/103** y
  specs de mapas **28/28** (`maps` 7/7, `map-editor` 15/15, `persistence` 1/1,
  `export` 3/3, `perf` 1/1 y `assets-quarantine` 1/1), con carga y paneo dentro
  de umbral y apertura en frío de **968–991 ms**. **QA: PASS** en la tercera
  pasada y **seguridad: PASS con 0 HIGH**. Solo queda la publicación local. La
  fase C (#155) no se ha abierto.

## Nota de seguimiento (2026-11-30)

Al abrir la fase C (#155) se ratificó el contrato de las herramientas
avanzadas. Esta nota **no cambia** la decisión de este ADR; registra que:

- #155 **evoluciona** el documento `world-craft-map` y el estilo
  `world-craft-map-style` a **v3** con etiqueta opcional por feature y fondo
  raster local en el estilo, con migración **solo de lectura** v1/v2→v3 y sin
  migración SQL (`0010_maps` y `user_version` 11 intactas). El detalle está en el
  [ADR 0036](0036-documento-estilo-mapa-v3-etiquetas-raster.md), D-060, que
  evoluciona este ADR y el [ADR 0035](0035-documento-estilo-mapa-v2.md) sin
  supersederlos.
- La política de `Multi*`/agujeros, el teclado AA mínimo, la medición de 2.000 y
  la exportación a extensión completa que este ADR dejó abiertos se concretan en
  el ADR 0036 y en [`tasks/task-issue-155.json`](../../tasks/task-issue-155.json).
- **#155 está implementada y verificada** (2026-11-30): el ADR 0036 conserva la
  decisión y añade una nota de verificación con la migración, los canales, la
  exportación y la medición de 2.000; QA y seguridad dieron PASS.
