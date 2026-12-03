# ADR 0038 — Motor de lienzo raster: WebGL2 nativo, documento determinista y límites del MVP

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-12-01
- **Fecha del documento:** 2026-12-02
- **Issue:** #161
- **Decisiones del registro:** D-062
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0008, ADR 0033, ADR 0034, ADR 0035, ADR 0036

## Contexto

El editor de mapas de producto es vectorial: MapLibre GL JS 6.19.0, Terra Draw
1.40.0 y un documento v3 con capas `region`/`path`/`point`, etiquetas y fondo
raster (ADR 0008, 0034, 0035 y 0036). La épica #160 cambia el objetivo de
producto: un **lienzo raster de pintura cartográfica** al estilo
Wonderdraft/Inkarnate, con pinceles de terreno y agua, sellos de relieve y
vegetación, ríos y caminos, rugosidad y densidad, lugares y nombres.

Antes de comprometer el documento v4 y reescribir el editor, el spike #161 midió
en el build real de Electron el motor, la latencia de interacción, la memoria,
el tamaño del documento y la exportación. El prototipo se abrió solo por
`#/internal/raster-spike`, con seis capas, 2048×1152 y 4096×2304, Canvas 2D y
WebGL2, y datos deterministas. **Este ADR fija la dirección técnica y los
límites del MVP; no implementa el editor raster ni convierte los mapas v3.**

## Decisión

**GO condicional con límites.** Se elige **WebGL2 nativo** para el futuro editor
raster. El veredicto es condicional porque los umbrales blandos de 16,7 ms se
miden como latencia visible cuantizada por `requestAnimationFrame`: en la
evidencia final, WebGL2 queda en 17,4–21,0 ms p95 y Canvas 2D en
42,3–48,9/122,0–125,4 ms, aunque el coste de CPU sea ≤0,7 ms, no haya long tasks
y el paneo se mantenga en ~60 fps. No es un NO-GO ni activa el plan B.

1. **Motor: WebGL2 nativo, sin PixiJS.** Canvas 2D no es viable para pintar a
   60 fps con seis capas y preview: p95 de 42,3–48,9 ms a 2048 y
   122,0–125,4 ms a 4096, con picos de 0,51–0,54 s y 2,45–2,52 s. WebGL2 da
   preview p95 de 17,8–18,3/18,9–21,0 ms, commit p95 de 17,4–18,5 ms, paneo de
   59,86–59,88 fps y 0 long tasks a 2048/4096. El editor de mapas ya exige
   WebGL2 porque MapLibre 6 lo necesita, así que el editor raster no añade un
   requisito nuevo. Canvas 2D queda como referencia y laboratorio, **no como
   motor de pintura**.
2. **Documento: operaciones deterministas como fuente de verdad.** Cada
   operación guarda su tipo, capa, semilla, puntos y parámetros de pintura. El
   `bbox` no se serializa: se deriva en memoria y alimenta el índice espacial.
   El raster por capa es una **caché reconstruible**; no se guardan píxeles como
   fuente. Los JSON medidos a 2048 son 571 kB con 2.000 operaciones, 1,43 MB con
   5.000 y 1,69 MB con 10.000 sellos; a 4096 son ≈580 kB, 1,46 MB y 1,70 MB,
   también por debajo del límite de **8 MiB** del documento de mapa (ADR 0036).
3. **Deshacer: replay de rectángulo sucio con índice espacial.** Con 2.000
   operaciones, las dos corridas del 02/12 dan p95 de 1,1–2,1 ms con replay
   sucio, 0,3–0,6 ms con snapshot de región y 7,7–8,0 ms con replay completo de
   capa; la corrida del 01/12, más conservadora, dio 1,9–2,8 ms, 1,1–1,35 ms y
   14–15 ms. El snapshot consume memoria y exige presupuesto y evicción; se elige
   **dirty-replay** por equilibrio memoria/latencia. El snapshot de región
   acotado queda como respaldo si el rectángulo es pequeño y cabe; **nunca se
   guardan snapshots del lienzo completo**.
4. **Etiquetas e iconos: overlay editable en pantalla.** Los textos e iconos
   viven en un overlay DOM/SVG y se rasterizan solo al exportar PNG; en el SVG
   se emiten como `<text>` escapado para conservar nitidez y texto
   seleccionable. La lista de anotaciones del panel es su representación
   accesible. El raster de fondo del SVG va como WebP de calidad 0,90 (o PNG si
   el navegador no codifica WebP).
5. **Exportación en memoria, sin archivos temporales.** PNG a 1x/2x/4x con tope
   de **40 MPx**; a 2048, 4x son 37,7 MPx y tarda 0,92 s de mediana (0,92–0,94
   entre corridas; menos de 1,2 s en las pasadas); a 4096, 4x son 151 MPx y se
   bloquea con motivo visible. SVG con raster WebP q=0,90 por capa más texto
   vectorial: 3,80 MB a 2048 y 11,85 MB a 4096, dentro del presupuesto de
   16 MiB (2,46 s y 9,62 s de generación). **PNG sigue siendo PNG y SVG sigue
   siendo SVG**; no se crean archivos temporales ni se usa IPC.
6. **Límites del MVP: 6 capas, 5.000 trazos y 10.000 sellos, 2048 px y 8 MiB.**
   Las escenas de 5.000 y 10.000 se midieron por separado; la combinación
   simultánea no se ejecutó. **4096×2304 queda fuera del MVP**: el pico del
   proceso llega a ≈4,1 GB en el benchmark (tres pasadas, creación de motores y
   exportaciones), la memoria estimada del motor sube a 222–294 MB y el preview
   de Canvas 2D es inviable (122,0–125,4 ms p95). WebGL2 a 4096 **es viable en
   rendimiento** (preview 18,9–21,0 ms, 59,86–59,88 fps), pero el pico de proceso
   y el coste lo dejan fuera del MVP. **3072 no se midió** y no se declara
   soportado. La memoria del motor es 60–78 MB a 2048; el pico del proceso de
   ≈2,2–4,1 GB incluye Chromium/GPU y es una **referencia del benchmark**, no un
   presupuesto del motor.
7. **Reutilización y transición.** Se conservan el CRUD de mapas, la tabla
   `maps`, el documento JSON, el autoguardado, las versiones, la papelera, la
   búsqueda, la transferencia, los assets, las copias y la exportación nativa.
   Se sustituyen MapLibre/Terra Draw, la proyección geográfica, la cámara y las
   herramientas vectoriales por el motor raster y su propio pan/zoom, pinceles y
   sellos. **Los mapas v3 siguen siendo el editor de producto hasta la conversión
   v4**; este ADR fija la dirección, no implementa el producto.
8. **Plan B no activado.** Si WebGL2 no cumpliera en el equipo objetivo, el plan
   B es un editor por capas WebP con IPC de assets. No se activa; si se
   activara, exigiría un ADR nuevo y no se abriría la fase v4 con este motor.
9. **Prototipo interno retirado.** El laboratorio vivió oculto por
   `#/internal/raster-spike`, fuera del rail, la paleta, `lastView`, la búsqueda
   y el manual. No era una función de producto y **se retiró el 2026-12-03 en
   #168** al abrirse y probarse el editor raster v4.

Este ADR **no supersede** los ADR 0008, 0033, 0034, 0035 ni 0036. El editor
vectorial v3 sigue vigente y el raster es una línea de producto futura; la
conversión v3→v4 y el motor de producto necesitarán su propio ADR.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Canvas 2D con capas offscreen** | Preview p95 de 42,3–48,9 ms a 2048 y 122,0–125,4 ms a 4096, con picos de 0,51–0,54 s y 2,45–2,52 s; no sostiene el objetivo de pintar a 60 fps con seis capas y preview. Se conserva como referencia y laboratorio, no como motor de producto. |
| **PixiJS sobre WebGL** | WebGL2 nativo cubre instancing, atlas, caminos triangulados y capas offscreen sin una dependencia adicional, sin capa de abstracción y sin coste de mantenimiento. PixiJS no aporta una ventaja medida en este caso. |
| **Solo píxeles como fuente de verdad** | El raster completo es grande y opaco, no es portable, no permite replay determinista ni deshacer barato, y complica las copias y la conversión. Las operaciones deterministas dan el mismo resultado con un documento pequeño. |
| **Snapshots completos para deshacer** | Un snapshot RGBA del documento de 2048×1152 son 9,4 MB y uno de 4096×2304 son 37,7 MB; un historial de decenas de pasos no cabe en el presupuesto de memoria. El snapshot de región acotado se mantiene solo como respaldo. |
| **SVG 100% vectorial** | Los pinceles de terreno y agua, la rugosidad y los sellos son raster por naturaleza; vectorizarlos dispararía el número de nodos y perdería la textura buscada. El texto sí queda vectorial en el SVG. |
| **Pack de assets externo** | Añade licencias, descargas, red y tamaño; el atlas procedural local de 512² con tres variantes por tipo cubre la escena del MVP con coste 0 € y sin dependencias. La importación de packs queda fuera del MVP. |
| **Incluir 4096 en el MVP** | El pico del proceso llega a ≈4,1 GB en el benchmark, el motor sube a 222–294 MB y el preview de Canvas 2D es inviable (122,0–125,4 ms p95); WebGL2 a 4096 es viable en rendimiento (18,9–21,0 ms de preview, 59,86–59,88 fps), pero el pico de proceso y el coste lo dejan fuera del MVP. Se medirá y optimizará antes de ofrecerlo. |
| **Plan B: capas WebP + IPC de assets** | No se activa: WebGL2 cumple a 2048. Se documenta como salida si el motor falla en el equipo objetivo; exigiría un ADR nuevo. |

## Consecuencias

### Positivas

- A 2048, WebGL2 mantiene la interacción en uno o dos frames visibles, el paneo
  a 59,86–59,88 fps y 0 long tasks; el coste de CPU por preview/commit es ≤0,7 ms.
- El documento determinista es pequeño y portable: 2.000 operaciones ocupan
  571 kB y las escenas de 5.000 y 10.000 sellos quedan muy por debajo de 8 MiB.
- El deshacer por rectángulo sucio es barato (1,1–2,1 ms con 2.000 operaciones
  en las corridas del 02/12; 1,9–2,8 ms en la del 01/12) y no exige snapshots
  completos.
- Las etiquetas se editan con nitidez y accesibilidad, y el SVG exportado
  conserva texto vectorial seleccionable.
- La exportación se hace en memoria, sin archivos temporales, sin IPC y sin
  red; no se añade ninguna dependencia nueva.
- Se reutiliza la mayor parte del producto (CRUD, persistencia, assets,
  versiones, papelera, búsqueda, transferencia y exportación nativa) y los
  mapas v3 no cambian.

### Negativas y riesgos

- **4096 queda fuera del MVP por el pico de proceso (≈4,1 GB) y el coste, no
  por el rendimiento de WebGL2** (18,9–21,0 ms de preview y 59,86–59,88 fps);
  3072 no se midió. No se puede prometer ninguno de los dos sin una nueva
  medición.
- El pico del proceso del benchmark es alto (≈2,2–4,1 GB) y el de 2048 WebGL2
  también llega a 3,6 GB por la creación/destrucción de motores y las
  exportaciones; hay que medir una sesión real y liberar contextos antes de
  prometer memoria.
- El preview de WebGL2 queda en 17,8–21,0 ms p95 y el commit en 17,4–18,5 ms
  por la cuantización de `requestAnimationFrame`, por encima del umbral blando de
  16,7 ms; el preview de Canvas 2D queda en 42,3–48,9/122,0–125,4 ms. El coste de
  CPU es ≤0,7 ms, pero la latencia visible no baja de un frame.
- El SVG embebe el raster como WebP q=0,90, así que el terreno y los sellos
  tienen pérdida; el texto sigue vectorial. A 4096 el SVG tarda 9,62 s y pesa
  11,85 MB, como referencia.
- El PNG 4x de 2048 tarda 0,92 s y mantiene la UI en `loading`; el de 4096 está
  bloqueado por el tope de 40 MPx.
- El dibujo y la selección son de ratón; el teclado cubre pan/zoom y los
  controles, no la pintura. Es una deuda de accesibilidad para v4.
- El prototipo dejó código en el renderer, ya retirado el 2026-12-03 en #168; no
  hay persistencia v4, migración ni conversión de mapas implementadas.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Laboratorio comprobado con **11 filas** de layout: 1024/1280/1600 × Claro/Oscuro expandido y plegado en 1024/1600 × ambos temas y 1280 Claro; sin scroll horizontal; lienzo 16:9 de 671×377, 614×345 y 863×485 px; el aside se apila a 1024. El producto v3 no cambia. |
| Temas (Claro/Oscuro) | La escena usa constantes de color porque Canvas/WebGL no leen CSS; la interfaz usa los tokens v2 en ambos temas. Contraste AA verificado (bosque/montaña/camino sobre terreno 5,86/4,20/3,64:1; etiqueta sobre halo 14,55:1) y axe sin críticos ni graves en todas las filas y estados. |
| Accesibilidad | 31/31 paradas de foco, sin `tabindex` positivo, control mínimo de 28 px, un `aria-live`, foco visible y movimiento reducido (`motion.loops=[]`); medición sin solape y foco en Detener a 1024/1280/1600. El lienzo es `role="img"` con resumen accesible y la lista de anotaciones cubre el texto. Pintar sigue siendo de ratón. |
| Seguridad y privacidad | Renderer puro: sin cambios en `src/main`, `src/preload` ni `src/shared`, y sin IPC, CSP, assets, red ni telemetría. Datos en memoria y exportaciones en memoria; no se crean temporales ni se exponen rutas. |
| Datos y preservación | Sin migración SQL ni cambios en `maps`; los documentos v3 quedan intactos. La conversión v3→v4 exigirá versionado, copia previa y preservación en su propia issue. |
| Coste | 0 €/mes: WebGL2 nativo, atlas procedural propio y ninguna dependencia, cuenta ni servicio externo. |
| Portabilidad de datos | Documento JSON determinista, PNG y SVG en formatos abiertos; el raster por capa es caché y no la fuente. La exportación/importación v4 se definirá con el formato. |

## Riesgos de free tier y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| WebGL2 ausente o en software en el equipo objetivo | Sin coste, pero el motor no arranca | Sonda de WebGL2, estado `unsupported` y fallback Canvas 2D solo para laboratorio; medir en hardware real antes de v4 | Issue de implementación v4 |
| Memoria del proceso y de la GPU a 4096 | Hasta ≈4,1 GB de pico en el benchmark | 4096 fuera del MVP, tope de 40 MPx, liberar contextos y medir una sesión real | v4 y nueva medición |
| Rendimiento de WebGL2 a 4096 | 18,9–21,0 ms de preview y 59,86–59,88 fps; viable, pero el pico de proceso es ≈4,1 GB | No se ofrece en el MVP; optimizar memoria y coste antes de abrirlo | v4 |
| SVG grande o lento | 11,85 MB y 9,62 s a 4096 | Presupuesto de 16 MiB, 4096 fuera del MVP y error de presupuesto visible | v4 |
| Dependencia de un pack externo | No aplica: atlas procedural local | Sin descargas, licencias ni red; tres variantes por tipo | — |
| Servicio en la nube o telemetría | No aplica: todo es local | Sin cuentas, red ni analítica | — |
| Cambio de Electron/Chromium o del driver | Puede alterar las cifras | Repetir el benchmark en cada actualización relevante | v4 |
| Límite de 8 MiB del documento | El documento crece con nuevas funciones | Medir el documento combinado y separar capas o subir el límite con un ADR nuevo | v4 |
| Preset 3072 de la épica | No medido | No ofrecerlo hasta medirlo; no declararlo validado | v4 |

## Plan de revisión

- La **issue de implementación del editor raster v4** reabre esta decisión para
  medir 3072 y 4096, la escena combinada de 5.000 trazos + 10.000 sellos, la
  memoria de una sesión real, la persistencia, la migración v3→v4, el pack de
  assets y la pintura por teclado.
- Cualquier cambio de motor, modelo de documento, estrategia de deshacer o
  límites de exportación exige un **ADR nuevo**; este ADR no se edita para
  cambiar la decisión.
- El **plan B** (capas WebP + IPC de assets) solo se activa si WebGL2 falla en
  el equipo objetivo y también exige un ADR nuevo.
- El laboratorio se retiró el 2026-12-03 en **#168** al abrir la fase v4; nunca
  se presentó como función de producto.
- Las cifras se repiten si cambia Electron, Chromium, la GPU o el driver de
  referencia, y antes de prometer 3072 o 4096.

## Referencias

- Issue: #161, épica #160; retirada: #168.
- [`tasks/task-issue-161.json`](../../tasks/task-issue-161.json): plan,
  evidencia, QA y seguridad.
- [`docs/mapas/spike-raster.md`](../mapas/spike-raster.md): método, umbrales,
  tablas de resultados, comparación, límites y veredicto.
- `test-results/qa-161/benchmark-{canvas2d,webgl2}-{2048,4096}.json` (ignorado
  por git): cuatro informes de tres pasadas, con el entorno embebido en cada
  uno; `layout.json` y `webgl2-probe-*.json`.
- [`docs/adr/0008-maplibre-terra-draw-react-flow-elk.md`](0008-maplibre-terra-draw-react-flow-elk.md):
  motor vectorial que sigue vigente para v3.
- [`docs/adr/0033-spike-mapas-m2-01.md`](0033-spike-mapas-m2-01.md): precedente
  de método y umbrales del spike vectorial.
- [`docs/adr/0034-editor-mapas-m2-02.md`](0034-editor-mapas-m2-02.md),
  [`docs/adr/0035-documento-estilo-mapa-v2.md`](0035-documento-estilo-mapa-v2.md)
  y [`docs/adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md`](0036-documento-estilo-mapa-v3-etiquetas-raster.md):
  producto v3, persistencia y límite de 8 MiB que se reutilizan.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-062.
- [`docs/arquitectura.md`](../arquitectura.md), §2.23.
- El prototipo, sus pruebas y su contrato UI se retiraron el 2026-12-03 en #168 y
  solo pueden consultarse en el historial de git (`src/renderer/raster-spike/`,
  `tests/e2e/raster-spike.spec.ts` y el contrato UI).

## Nota de verificación (2026-12-02)

La verificación final se hizo con el prototipo de la rama
`feat/issue-161-raster-spike` y la evidencia regenerada en `test-results/qa-161/`
(ignorado por git) tras las correcciones UI. La decisión no cambia: WebGL2
nativo, documento determinista, dirty-replay, 2048 en el MVP, 4096 fuera y 3072
sin medir. Los cuatro informes `benchmark-{canvas2d,webgl2}-{2048,4096}.json`
contienen tres pasadas cada uno; el entorno va embebido en cada informe (no hay
un `environment.json` separado) y las sondas `webgl2-probe-*.json` confirman
WebGL2 disponible en ANGLE/Adreno X2-45.

Cifras finales de QA: Canvas 2D preview p95 48,9/125,4 ms (máx. 537,2/2.449,5
ms) y commit 18,3/18,0 ms; WebGL2 preview 17,8/18,9 ms y commit 18,5/18,1 ms;
paneo 59,83/58,15 fps en Canvas 2D y 59,86/59,88 fps en WebGL2, con 0 long tasks
en las cuatro matrices. Entre las dos corridas del 02/12: Canvas 2D
42,3–48,9/122,0–125,4 ms, WebGL2 17,8–18,3/18,9–21,0 ms y commit 17,4–18,5 ms.
Carga de 5.000: 147,9/194,0/225,4/436,2 ms (rango 137,7–147,9/194,0–265,6/
225,4–226,5/356,3–436,2). JSON: 571 kB, 1,43 MB y 1,69 MB a 2048 (≈580 kB,
1,46 MB y 1,70 MB a 4096). Deshacer: 1,1–2,1 ms dirty-replay, 0,3–0,6 ms
snapshot y 7,7–8,0 ms layer; la corrida del 01/12 dio 1,9–2,8 / 1,1–1,35 /
14–15 ms. PNG 4x de 2048: 37,7 MPx y 0,92 s (0,92–0,94 entre corridas; <1,2 s
en las pasadas); a 4096 se bloquea. SVG de WebGL2: 3,80/11,85 MB y 2,46/9,62 s.
Motor: 60–78 MB a 2048 y 222–294 MB a 4096; proceso: ≈2,2–4,1 GB de pico
(2.149–4.139 MB; base 623–1.005 MB, después 1.792–2.316 MB; delta pico
1.524–3.424 MB; GPU 1.509–2.820 MB), como referencia del benchmark, no
presupuesto del motor.

`layout.json` recoge 11 filas: 1024/1280/1600 × Claro/Oscuro expandido y plegado
en 1024/1600 × ambos temas y 1280 Claro; lienzo 671×377, 614×345 y 863×485 px;
sin scroll horizontal; axe con 0 críticos y 0 graves en todas las filas, en
anotaciones, 4096 bloqueado y ejecución; 31/31 paradas de foco;
`motion.loops=[]`; `measure[].noOverlap=true` y `focusOnStop=true` a
1024/1280/1600; aside apilado a 1024. **QA: PASS (2026-12-02, 0 checks
missing)**; E2E de `tests/e2e/raster-spike.spec.ts` **7/7**; typecheck, lint,
build, **1.316** unitarias, **450** de componentes y **299** de integración en
verde. El estado de error no se fuerza en E2E: se cubre con prueba de componente
y queda registrado en `layout.json.notCovered.error`.

Residuales aceptados: 4096 fuera del MVP por el pico de proceso (≈4,1 GB) y el
coste, aunque WebGL2 sea viable en rendimiento a 4096 (18,9–21,0 ms de preview y
59,86–59,88 fps); 3072 sin medir; motor de 60–78 MB a 2048 y 222–294 MB a 4096;
pico del proceso de ≈2,2–4,1 GB como referencia, no del motor; preview de
WebGL2 17,8–21,0 y commit 17,4–18,5 ms por cuantización de rAF, y Canvas 2D en
42,3–48,9/122,0–125,4 ms; SVG con WebP q=0,90 (pérdida en el raster); PNG 4x de
2048 en 0,92 s; pintura solo con ratón; escena combinada de 5.000 trazos +
10.000 sellos no ejecutada; prototipo retirado el 2026-12-03 en **#168**;
persistencia, migración y conversión v3→v4 no implementadas. Esta nota sustituye
las cifras del 2026-12-01 y no cambia la decisión.

## Nota de retirada (2026-12-03)

El laboratorio `#/internal/raster-spike`, su código, estilos, pruebas y textos se
retiraron en **#168** tras abrirse y probarse el editor raster v4 (172A #190 y
172B #191, PR #193 y #194 fusionadas en `dev`). La evidencia de método,
umbrales y cifras se conserva en este ADR, en
[`docs/mapas/spike-raster.md`](../mapas/spike-raster.md) y en
[`tasks/task-issue-161.json`](../../tasks/task-issue-161.json); el prototipo
permanece recuperable en el historial de git. La decisión no cambia.
