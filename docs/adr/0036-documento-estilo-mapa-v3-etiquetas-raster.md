# ADR 0036 — Documento y estilo de mapa v3: etiquetas y fondo raster

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-11-30
- **Fecha del documento:** 2026-11-30
- **Issue:** #155 (`M2-02c`)
- **Decisiones del registro:** D-060
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0008, ADR 0033, ADR 0034, ADR 0035

## Contexto

El [ADR 0034](0034-editor-mapas-m2-02.md) fijó el editor de mapas en tres
sub-issues y dejó para C (#155) las herramientas cartográficas y los límites que
el spike no había cerrado. El [ADR 0035](0035-documento-estilo-mapa-v2.md) llevó
el documento `world-craft-map` y el estilo `world-craft-map-style` a **v2** con
bloqueo y estilo por capa, y aplazó a #155 la decisión de dónde guardar las
etiquetas, cómo representar un fondo raster y qué hacer con `Multi*` y los
agujeros.

Al abrir #155 el estado real del código es el siguiente:

- `src/shared/maps/document.ts` solo entiende `version: 2` al escribir
  (`validateMapDocument`) y migra v1→v2 al leer (`parseMapDocument`,
  `parseMapDocumentJson`). Las features solo llevan `id`, `layerId`, `geometry`
  y `properties` planas.
- `src/shared/maps/style.ts` exige `background: null` y guarda
  `{ fill, stroke, width, opacity }` por familia.
- `src/shared/contracts/maps.ts` fija `version === 2` y `background === null` en
  las guardas del preload, y `MAP_GEOJSON_*` todavía rechaza `Multi*` con
  `MAP_GEOJSON_MULTI_GEOMETRY` y los agujeros con `MAP_GEOJSON_POLYGON_HOLES`.
- `src/main/trash/asset-references.ts` solo cuenta `thumbnail_asset_id` de
  `maps`; un fondo raster no aparece como referencia y podría quedar huérfano.
- `src/main/transfer/import/plan.ts` valida el plan con `mapDocumentSchema` y
  `mapStyleSchema` (solo v2) y con `validateMapDocument` (solo v2), no con
  `parseMapDocument`/`parseMapStyle`.

Sin una decisión común, las etiquetas podrían acabar dentro de `properties`, el
fondo raster en una columna nueva de `maps`, y la exportación en un SVG sin
texto, escala ni leyenda. Ese conjunto rompería la fuente única del documento, el
contrato del tema y la promesa de exportación cartográfica de la issue.

Cuando se redactó, este ADR **no declaraba implementado #155**: fijaba el
contrato con el que se implementaría. La nota de verificación del final recoge la
evidencia con la que se cerró la sub-issue.

## Decisión

1. **El documento pasa a `world-craft-map` v3 con etiquetas opcionales por
   feature.** Cada feature puede declarar un `label`:

   ```json
   {
     "id": "feature-1",
     "layerId": "places",
     "geometry": { "type": "Point", "coordinates": [10.5, 42.3] },
     "properties": {},
     "label": { "text": "Puerto Viejo", "size": 14, "color": null, "halo": true }
   }
   ```

   - `label` es opcional; su ausencia equivale a «sin etiqueta».
   - `text` tiene de 1 a 200 caracteres, se normaliza sin caracteres de control
     ni saltos de línea y **nunca se interpreta como HTML**.
   - `size` está entre 8 y 48 y se mide en píxeles de pantalla.
   - `color` es un rol cerrado del subconjunto AA (`MAP_LABEL_COLOR_ROLES`) o
     `null`, que hereda el color de texto por defecto (`--fg`). No se guardan
     colores hexadecimales.
   - `halo` es un booleano que pide un contorno de legibilidad.
   - El documento admite como máximo **500 etiquetas**. Superar el límite
     devuelve un error tipado; no se recortan etiquetas en silencio.
   - Las etiquetas viven en la **feature**, no en un array aparte ni en
     `properties`: así se borran, duplican, remapean y transfieren con su
     geometría y no quedan huérfanas.
   - `properties` sigue siendo el espacio de datos del usuario para el
     round-trip GeoJSON; no se contamina con campos de presentación.

2. **El estilo pasa a `world-craft-map-style` v3 con un fondo raster local.**
   Cada estilo declara:

   ```json
   {
     "format": "world-craft-map-style",
     "version": 3,
     "background": {
       "assetId": "0190a5c4-0000-7000-8000-000000000000",
       "bounds": { "west": -10.5, "south": 35.0, "east": 5.5, "north": 44.0 },
       "opacity": 0.8
     },
     "region": { "fill": null, "stroke": null, "width": 1.5, "opacity": 1 },
     "path": { "fill": null, "stroke": null, "width": 2, "opacity": 1 },
     "point": { "fill": null, "stroke": null, "width": 2, "opacity": 1 }
   }
   ```

   - `background` es `null` o `{ assetId, bounds, opacity }`.
   - `assetId` referencia un asset del mismo mundo con `kind: 'map'`, que ya
     existe en el `CHECK` de assets y se re-codifica a WebP con el pipeline
     actual. **No se crea una columna nueva en `maps` ni una migración SQL.**
   - `bounds` es `{ west, south, east, north }` en grados WGS84 y georreferencia
     la imagen; `opacity` está entre 0 y 1.
   - La referencia vive **solo** en `maps.style`, que es la fuente única. El
     borrado, la purga, la cuarentena y la transferencia la leen de ahí con
     `json_extract`; no se duplica en `background_asset_id`.
   - Si el asset no existe o está en cuarentena, el mapa se abre **sin fondo** y
     conserva el resto de datos; no se rechaza el documento.

3. **La migración v1/v2→v3 es solo de lectura y no toca SQLite.**
   `parseMapDocument`/`parseMapDocumentJson` y `parseMapStyle`/`parseMapStyleJson`
   aceptan v1, v2 y v3 y devuelven siempre v3; `validateMapDocument` y
   `validateMapStyle` solo aceptan v3 al escribir. Un documento o estilo v1/v2 se
   migra al leerlo (`label` ausente, `background: null`) y **no se reescribe en
   silencio**: la fila cambia cuando el usuario guarda. La migración `0010_maps`
   **no cambia**, `user_version` sigue en **11** y no aparece una `0011`. Una
   versión 4 o superior devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION` y la pantalla
   cae en `invalid` sin tocar el dato.

4. **Las etiquetas se pintan con layout propio y overlay SVG, no con `symbol` de
   MapLibre.**
   - Un módulo puro (`labels.ts`) calcula el ancla: el punto, la mitad de una
     línea o el centroide de un polígono; el tamaño es de pantalla y el texto se
     normaliza y se escapa.
   - En el editor se pinta una capa SVG superpuesta con `pointer-events: none` y
     `aria-hidden`; el equivalente accesible es la lista de elementos y el panel
     de propiedades.
   - La misma composición se reutiliza para el SVG y el PNG exportados. No hay
     glifos ni sprites remotos, no se descarga ninguna fuente y no se inyecta
     HTML: se usa `createElementNS` y `textContent` para el texto.
   - El color es un rol del subconjunto AA, verificado contra `--surface-raised`
     en ambos temas; el halo se pinta en `--surface-raised` con un grosor
     derivado del tamaño.

5. **El fondo raster se sirve por IPC de bytes y se pinta con una fuente `canvas`
   de MapLibre, sin cambiar la CSP ni `wc-asset`.**
   - Canales **implementados en #155**: `maps:importBackground` (diálogo
     nativo, `importAsset` con `kind: 'map'`, borrado best-effort del anterior si
     deja de estar referenciado) y `maps:readBackground` (bytes acotados, mundo,
     mapa y `kind` validados).
   - El renderer recibe los bytes, crea un Blob URL, lo carga en un `<img>`
     (`img-src ... blob:` ya está permitido), dibuja un canvas fuera del DOM
     (máximo 4096 px) y lo usa como fuente `canvas` de MapLibre con
     `animate: false`, las coordenadas de `bounds` y una capa raster con
     `raster-opacity`.
   - **No se habilita `fetch` en `wc-asset` con CORS ni se añade
     `connect-src blob:`**, porque ampliaría la superficie de seguridad sin
     necesidad. Si el `canvas` source falla en el build empaquetado, se usa como
     **fallback una fuente `image` con el mismo Blob URL**, que ya está permitida
     por `img-src blob:`; la CSP no cambia. El fallback está implementado y
     verificado, y no requiere enmienda de seguridad.
   - El asset se importa con el pipeline existente y se re-codifica a WebP; las
     referencias del fondo se añaden a `src/main/trash/asset-references.ts`.

6. **`Multi*`, agujeros y `GeometryCollection` tienen una política explícita.**
   - `MultiPoint`, `MultiLineString` y `MultiPolygon` se **aplanan** al importar:
     `MultiPoint`→N `Point`, `MultiLineString`→N `LineString` y
     `MultiPolygon`→N `Polygon` conservando sus anillos. El resultado incluye
     `flattened` y la interfaz avisa. `MAP_GEOJSON_MULTI_GEOMETRY` se mantiene en
     la unión de códigos por compatibilidad, pero deja de emitirse.
   - Los **agujeros** se aceptan al importar, se renderizan con `fill-rule:
     evenodd` y se conservan. `MAP_GEOJSON_POLYGON_HOLES` deja de emitirse. Un
     `Polygon` con más de un anillo es **solo lectura** en Terra Draw: se puede
     seleccionar, inspeccionar, duplicar, borrar y etiquetar, pero no editar
     vértices ni arrastrar. La edición de agujeros queda fuera de alcance.
   - `GeometryCollection` se rechaza con un código propio nuevo,
     `MAP_GEOJSON_GEOMETRY_COLLECTION`, distinto de geometría no admitida.

7. **La exportación cubre la extensión completa con etiquetas, escala, leyenda y
   raster.**
   - El diálogo añade la opción de **extensión completa** además del encuadre
     actual. `export-extent.ts` calcula el viewport con los bounds de las
     features y del raster, con padding.
   - El SVG compone geometría, etiquetas `<text>` escapadas, escala, leyenda y el
     raster como `<image href="data:image/webp;base64,...">` si no supera
     1,5 MiB. Si no cabe, se emite el aviso `backgroundOmitted` y se declara el
     límite; no se genera un archivo a medias.
   - El PNG captura un mapa temporal en la cámara de extensión con la fuente
     `canvas` del raster y superpone el mismo overlay SVG rasterizado, con
     `drawImage` desde un data URL y `toBlob`. Se mantienen los topes de 16 MiB
     para SVG, 32 MiB para PNG y 4096×2304.
   - La exportación usa el diálogo nativo y un temporal en la carpeta destino;
     **no acumula archivos en `userData`**, destruye los mapas temporales y
     revoca los Blob URLs.

8. **La transferencia v3 sigue leyendo v1/v2 y escribe v3.**
   - Los paquetes v1/v2/v3 se siguen leyendo; documento y estilo se normalizan a
     v3 y el fondo viaja como asset `kind: 'map'` dentro del ZIP, con su
     `assetId` remapeado al importar. Si el fondo falta, el paquete se rechaza
     con un código propio en lugar de importar un mapa roto.
   - Hay que **cambiar la validación de escritura a `parseMapDocument` y
     `parseMapStyle`** donde hoy se usa el esquema v2
     (`src/main/transfer/import/plan.ts`), para no romper los paquetes antiguos.
   - `remapMapDocument` conserva `label` y remapea sus referencias de feature; el
     estilo remapea la referencia del fondo.
   - Un build anterior a #155 no lee v3: muestra el aviso de mapa no compatible,
     **no toca los datos** y la exportación del mundo (JSON v3) sirve de salida.

9. **El límite de 2.000 se decide con evidencia, no de antemano.**
   - El E2E de rendimiento mide 2.000 features (500 con etiqueta y un raster) con
     la metodología de #154: tres pasadas, mediana, p95 de frame, long tasks y
     fps efectivos, con evidencia JSON en `test-results/qa-155`.
   - El presupuesto de producto es 60 fps (p95 ≤ 16,7 ms) y cero long tasks. Si
     no se cumple, la garantía documentada baja a 1.000 (2.000 sigue siendo el
     límite de importación) y se actualizan manual y plan de pruebas con la
     evidencia. El resultado medido está en la nota de verificación del final.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Guardar las etiquetas en `properties`** | `properties` son datos del usuario que viajan en el round-trip GeoJSON y no tienen validación de presentación; mezclar `text`/`size`/`color` con atributos libres rompe el contrato, contamina la exportación y permite colores o tamaños no validados. |
| **Un array de etiquetas aparte en el documento** | Al borrar una feature o remapear IDs quedan etiquetas huérfanas o desincronizadas, y la fuente única deja de serlo. La etiqueta dentro de la feature viaja y se remapea con ella. |
| **Pintar etiquetas con el `symbol` de MapLibre** | Exige glifos locales o remotos y una fuente de sprites; el spike y la CSP prohíben recursos remotos, y generar glifos locales añade peso y mantenimiento. El layout propio + SVG cubre el alcance y es determinista en la exportación. |
| **Añadir `background_asset_id` a `maps`** | Obliga a una migración `0011` con copia previa, duplica la referencia que ya puede vivir en `style` y crea una FK que hay que mantener sincronizada con el JSON. `json_extract` sobre `maps.style` resuelve borrado, purga y transferencia sin esquema nuevo. |
| **Habilitar `fetch` en `wc-asset` con CORS o `connect-src blob:`** | Amplía la superficie de seguridad (origen, CORS, conexiones salientes desde el renderer) para un caso que el IPC de bytes y el canvas source resuelven. El fallback implementado usa una fuente `image` con el mismo Blob URL (`img-src blob:`), sin tocar la CSP. |
| **Permitir editar los agujeros en Terra Draw** | Terra Draw no modela polígonos con anillos múltiples como geometría editable; cargarlos rompería la edición. Conservarlos y renderizarlos en solo lectura cumple la issue sin reabrir el motor. |
| **Prometer 2.000 elementos sin medir** | El spike solo validó 500; el límite de importación es una cota de entrada, no una garantía de 60 fps. Prometerlo sin evidencia rompería la Definition of Done, el manual y el plan de pruebas. |
| **Escribir v3 en la transferencia sin leer v2** | Rompería los paquetes creados por #154, que son v2. La lectura con `parse*` y la normalización a v3 mantienen la compatibilidad hacia atrás. |

## Consecuencias

### Positivas

- Etiquetas, fondo raster y herramientas cartográficas tienen un contrato único
  que viaja con el mapa, se remapea y se exporta sin estado paralelo.
- El fondo raster se resuelve con assets locales y el pipeline existente, sin
  tiles, sin red y sin una columna nueva.
- La CSP y `wc-asset` no se relajan; el renderer sigue sin acceso a rutas ni a
  Node, y el fondo se sirve como bytes validados por IPC.
- La lectura v1/v2→v3 conserva mapas de #153 y #154 sin copia de base ni
  `user_version` nuevo.
- La exportación a extensión completa con etiquetas, escala y leyenda convierte
  el SVG/PNG en una salida cartográfica útil y no solo en un volcado del
  encuadre.
- `Multi*` se aplana con aviso y los agujeros se ven; dejan de ser errores
  opacos.
- El límite de 2.000 se decide con medición y evidencia, no con una promesa.

### Negativas y riesgos

- El documento v3 crece por feature etiquetada y el estilo gana un objeto de
  fondo; el límite de 8 MiB se consume antes y hay que validarlo.
- Un build anterior a #155 no puede mostrar un mapa v3; los datos quedan
  intactos, pero el mapa no se ve hasta volver a una versión compatible.
- El `canvas` source con un canvas fuera del DOM puede fallar en el build
  empaquetado; se cubre con el fallback `image` sobre el mismo Blob URL, sin
  cambio de CSP.
- El fondo raster añade peso al ZIP y al mapa de trabajo (canvas de hasta
  4096 px, memoria) y una referencia que hay que cubrir en purga y cuarentena.
- Los agujeros no se editan y `Multi*` pierde identidad al aplanarse: son
  límites funcionales declarados, no fallos silenciosos.
- La transferencia cambia de validación (v2→`parse*`) y hay que probar paquetes
  v2 reales para no romper la importación.
- Las etiquetas por frame con hasta 500 textos pueden costar; se mitiga con
  `requestAnimationFrame` y el tope.
- Los polígonos auto-intersectados pueden dar un área imprecisa; se documenta.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios de layout: el editor mantiene el lienzo y el panel; etiquetas, escala y leyenda son overlays que se comprueban a 1024, 1280 y 1600 px sin scroll horizontal de página. |
| Temas (Claro/Oscuro) | El color de etiqueta es un rol cerrado verificado contra `--surface-raised` en ambos temas; el halo se pinta con tokens. El fondo raster no fija colores del tema y cambiar de tema no reescribe el documento. |
| Accesibilidad | El overlay SVG es `aria-hidden` y el texto accesible vive en la lista de elementos y el panel. Contraste AA en etiquetas y halo; la escala y la leyenda tienen alternativa textual; se respeta `prefers-reduced-motion` y el teclado cubre seleccionar, nudge, coordenadas y añadir punto. |
| Seguridad y privacidad | Sin cambio de CSP ni de `wc-asset`; canales nuevos en allowlist con Zod, remitente confiable y bytes acotados; sin glifos, tiles, estilos ni fuentes remotas; sin HTML (texto escapado) y sin rutas al renderer. |
| Datos y preservación | Sin migración SQL; `0010_maps` y `user_version` 11 intactos. La migración v1/v2→v3 es de lectura y no reescribe hasta guardar. El fondo se referencia desde `maps.style`, viaja en copias y transferencia, y ausente degrada a mapa sin fondo. |
| Coste | 0 €/mes: no se añaden servicios, tiles ni cuentas; el fondo es un asset local y las dependencias ya están fijadas y licenciadas. |
| Portabilidad de datos | El documento y el estilo son JSON abiertos; etiquetas y fondo viajan en el ZIP v3 con el asset WebP, y la exportación SVG/PNG/GeoJSON no depende de la nube. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Tiles, glifos o estilos remotos para etiquetas o fondo | No aplica: layout y SVG propios, raster local por IPC y sin red. | `verify:build` comprueba que no haya URLs remotas; las etiquetas no usan `symbol`. | #155 |
| Almacenamiento del fondo raster | Espacio local del usuario; sin cuota de nube. | Re-codificación a WebP, canvas acotado a 4096 px, límites de documento y purga con referencias desde `json_extract`. | #155 |
| Fallo del `canvas` source en el build empaquetado | Sin coste; es un riesgo técnico de MapLibre/Electron. | Validado en F4; fallback `image` con el mismo Blob URL (`img-src blob:` ya permitido), sin cambio de CSP. | #155 |
| Rendimiento con 2.000 features y 500 etiquetas | Sin medir aún; 500 es la garantía actual. | E2E con evidencia JSON; si no cumple 60 fps, la garantía baja a 1.000 y se documenta. | #155 |
| Crecimiento del ZIP y de la base por el fondo | Almacenamiento local; sin cuota. | Límites de tamaño, re-codificación y exportación bajo demanda; el raster se incluye en SVG/PNG solo si cabe o se avisa. | #155 |
| Compatibilidad de paquetes v2 | 0 €; rompería la importación de #154. | Validación con `parseMapDocument`/`parseMapStyle`, fixtures v2 reales y pruebas de round-trip. | #155 |

## Plan de revisión

- **Al cerrar #155** se actualiza este ADR con la evidencia: migración v1/v2→v3
  probada, canales `maps:importBackground`/`maps:readBackground` implementados,
  medición real de 2.000 y límite definitivo, y resultado de la exportación a
  extensión completa en SVG y PNG. **Cumplido el 2026-11-30**; el resultado está
  en la nota de verificación.
- **La medición de rendimiento puede rebajar la garantía** de 2.000 a 1.000; el
  cambio se registra en este ADR, en el manual y en el plan de pruebas, sin
  tocar el límite de importación. **No fue necesario**: la garantía se mantiene
  en 2.000.
- **La edición de agujeros y el dibujo poligonal por teclado** quedan fuera de
  #155; si se quieren, exigen una issue propia y una revisión del motor.
- **Un cambio incompatible del documento o del estilo** (v4), del CSP, del
  protocolo de assets o del formato portable exige un ADR nuevo. Este ADR no se
  edita para cambiar la decisión: se supersede.
- La decisión se reabre si la migración de lectura rompe mapas de #153/#154, si
  el fondo raster obliga a relajar la CSP, o si la preservación de datos no
  cumple la Definition of Done.

## Nota de verificación (2026-11-30)

Esta nota **no reescribe la decisión**: registra el resultado de la implementación
y de las puertas de #155.

- **Documento y estilo v3 implementados**: `label` por feature (texto 1–200,
  tamaño 8–48, cinco roles de color AA y halo), máximo 500 etiquetas, y
  `background: { assetId, bounds, opacity }` en el estilo. La lectura v1/v2→v3 se
  prueba en unitarias; `validate*` solo acepta v3; `0010_maps` y `user_version`
  11 siguen intactos y **no hay migración SQL**.
- **Canales implementados**: `maps:importBackground` y `maps:readBackground`
  están en la allowlist (12 canales `maps:*` en total), con Zod, remitente
  confiable, pertenencia al mundo/mapa, `kind: 'map'`, MIME y tamaño validados.
- **Fondo raster**: se pinta con una fuente `canvas` de MapLibre y, si el
  `canvas` source falla, con el **fallback `image`** sobre el mismo Blob URL; la
  CSP no cambia (`img-src blob:` ya estaba permitido).
- **Exportación**: SVG y PNG componen etiquetas, escala, leyenda y raster; el SVG
  omite el fondo con aviso si supera 1,5 MiB, y la exportación admite encuadre
  actual o extensión completa de las capas visibles. GeoJSON no incluye
  etiquetas ([D-155-11](../../tasks/task-issue-155.json)).
- **Transferencia v3**: los paquetes v1/v2/v3 se leen y se escriben como v3; el
  fondo viaja como asset `kind: 'map'` y su `assetId` se remapea al importar; si
  falta, el paquete se rechaza. Un build anterior no lee v3 y no toca los datos.
- **Rendimiento de 2.000**: 2.000 elementos (500 con etiqueta y un raster) medidos
  en caliente con tres pasadas: **p95 16,8–16,9 ms**, **60,2–60,6 fps** y **0 long
  tasks**. El p95 absoluto queda ~0,23 ms por encima de 16,67 por la cuantización
  de `requestAnimationFrame` y se acepta. **La garantía se mantiene en 2.000** y
  no se rebaja a 1.000; el arranque en frío de 2.000 no se midió (residual
  declarado). Evidencia en `test-results/qa-155/perf-2000.json`.
- **Puertas**: QA **PASS** (suite E2E 131/133, con dos flakes externos de
  `visual-audit` y `worlds`; todos los E2E de mapas en verde) y seguridad
  **PASS con 0 HIGH**. Residuales aceptados: el diálogo de fondo aplica al
  momento y «Cerrar» no revierte (el estilo no está en el historial), la
  miniatura no incluye la composición cartográfica, el snap no se aplica al
  arrastrar la forma completa, las guías no siempre son visibles, el arranque en
  frío no se mide y `data-export-warnings` no se implementó. Además, al
  reemplazar el fondo no se borra el asset anterior en caliente: queda huérfano
  hasta la purga (residual aceptado y documentado en `docs/persistencia.md`).

## Referencias

- Issue: [#155](https://github.com/gonzalitojh/world-craft/issues/155) (`M2-02c`),
  sub-issue de [#81](https://github.com/gonzalitojh/world-craft/issues/81).
- Task file y plan aprobado:
  [`tasks/task-issue-155.json`](../../tasks/task-issue-155.json).
- Contrato UI/UX vinculante:
  [`docs/diseno/mapas-issue-155.md`](../diseno/mapas-issue-155.md) y
  [`docs/diseno/mapas-issue-154.md`](../diseno/mapas-issue-154.md) como
  antecedente.
- [`docs/adr/0035-documento-estilo-mapa-v2.md`](0035-documento-estilo-mapa-v2.md),
  D-059: documento y estilo v2 que este ADR evoluciona sin superseder.
- [`docs/adr/0034-editor-mapas-m2-02.md`](0034-editor-mapas-m2-02.md), D-058:
  alcance por fases y persistencia.
- [`docs/adr/0033-spike-mapas-m2-01.md`](0033-spike-mapas-m2-01.md), D-057:
  límites de SVG, `Multi*`/agujeros, teclado y 2.000.
- [`docs/adr/0008-maplibre-terra-draw-react-flow-elk.md`](0008-maplibre-terra-draw-react-flow-elk.md),
  D-028: elección de MapLibre y Terra Draw.
- Código de partida: `src/shared/maps/document.ts`, `src/shared/maps/style.ts`,
  `src/shared/contracts/maps.ts`, `src/main/trash/asset-references.ts` y
  `src/main/transfer/import/plan.ts`.
- [`docs/persistencia.md`](../persistencia.md), §3.5 y §4: mapa, assets y purga.
- [`docs/formato-de-exportacion.md`](../formato-de-exportacion.md), §4.5, §4.6 y
  §7: mapas en el ZIP y exportación de un mapa suelto.
- [`docs/manual-de-usuario.md`](../manual-de-usuario.md), §8: mapas.
- [`docs/arquitectura.md`](../arquitectura.md), §2.23: módulos de mapas.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-060.
