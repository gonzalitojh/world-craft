# Spike #161 — Motor de lienzo raster, documento determinista y exportación

> **Estado:** cerrado el 02/12/2026 con **GO condicional con límites**
> ([ADR 0038](../adr/0038-motor-lienzo-raster.md), D-062). El prototipo fue
> **interno** y no una funcionalidad de producto: se abría solo por
> `#/internal/raster-spike` y no aparecía en el rail, la paleta, `lastView`, la
> búsqueda ni el manual. Se abrió con **#161** y **se retiró el 2026-12-03 en
> #168** al abrirse y probarse el editor raster v4; la evidencia (método,
> umbrales y cifras) se conserva en este documento.
> **Ámbito:** decidir con medidas el motor del futuro editor raster de #160
> (Canvas 2D frente a WebGL2), el modelo de documento, el deshacer, la
> exportación, la memoria y los límites del MVP. Sin SQL, IPC, red, telemetría
> ni cambios visibles de producto.
> **Evidencia:** [`tasks/task-issue-161.json`](../../tasks/task-issue-161.json) y
> los informes de `test-results/qa-161/` (ignorado por git), regenerados el
> 02/12/2026 tras las correcciones UI:
> `benchmark-{canvas2d,webgl2}-{2048,4096}.json`, `layout.json` y
> `webgl2-probe-*.json`. El entorno va embebido en cada informe de benchmark; no
> existe un `environment.json` separado.

## 1. Pregunta y criterios

El [ADR 0008](../adr/0008-maplibre-terra-draw-react-flow-elk.md) y los ADR
0034–0036 dejaron un editor vectorial v3 en producción. La épica #160 cambia el
objetivo a un lienzo raster de pintura cartográfica. El spike debía responder:

1. ¿Canvas 2D con capas offscreen o WebGL2 para 2048/4096 px, seis capas y miles
   de trazos?
2. ¿Cuánto tardan la previsualización de un pincel y la confirmación de un
   trazo? ¿Se mantienen 60 fps?
3. ¿Cuánto ocupa el documento con 1.000/5.000 trazos y 10.000 sellos? ¿Cabe en
   8 MiB?
4. ¿Cómo se deshace sin snapshots completos?
5. ¿Cómo se exporta PNG 1x/2x/4x y SVG sin archivos temporales?
6. ¿Qué memoria pico consume el editor y qué límites hay que declarar?
7. ¿Qué parte del editor vectorial se reutiliza y qué se sustituye?

Los umbrales aprobados en el plan de #161:

| Métrica | Umbral | Comprobación |
|---|---:|---|
| Carga de 5.000 | ≤ 2.000 ms (4096 ≤ 5.000) | `loads` |
| Preview p95 | ≤ 16,7 ms | `previewFrame` |
| Commit p95 | ≤ 16,7 ms (4096 ≤ 33) | `commitFrame` |
| Paneo p95 · fps | ≤ 16,7 ms · ≥ 59 fps | `pan` |
| Long tasks | 0 | `longTasks` |
| Memoria incremental | ≤ 300 MB a 2048 y ≤ 600 MB a 4096; total ≤ 800 MB/1,3 GB | `memory` |
| JSON de 2.000 | ≤ 8 MiB | `json` |
| Deshacer p95 con 2.000 | ≤ 16,7 ms en la mejor estrategia | `undo` |
| PNG 1x · 2x · 4x | ≤ 2.000 ms · ≤ 5.000 ms · ≤ 10 s y ≤ 40 MPx | `exports` |
| SVG | ≤ 16 MiB | `svg.bytes` |

**GO** con todo en umbral; **GO condicional** si falla un umbral no duro; **NO-GO**
con < 30 fps, > 1 GB incremental, deshacer > 100 ms en las tres estrategias o
JSON de 2.000 > 16 MiB. El plan también admitía rebajar la garantía a 1.000
trazos o 3072 px; no fue necesario para 2048.

## 2. Método reproducible

- **Prototipo interno.** Solo por `#/internal/raster-spike`, con un banner que
  declara que no es una función del producto. No escribe datos, no usa IPC y no
  hace peticiones de red.
- **Seis capas canónicas**, de abajo arriba: `terrain`, `water`, `relief`,
  `vegetation`, `routes` y `annotations`. Canvas 2D usa seis canvas offscreen;
  WebGL2 usa seis capas con texturas/FBO, instancing de dabs y sellos, caminos
  triangulados y un atlas procedural.
- **Dos tamaños:** 2048×1152 y 4096×2304 (16:9). La escena incluye terreno,
  agua, bosque, montaña, camino y etiqueta.
- **Datos deterministas.** Las escenas `strokes-1k`, `strokes-2k`, `strokes-5k`
  y `stamps-10k` se generan con una semilla estable; cada operación lleva su
  propia semilla. Repetir la generación produce el mismo documento y los mismos
  píxeles. Los documentos se generan **antes** de medir la carga.
- **Carga.** `performance.now()` alrededor de `engine.load(document)` y la
  primera composición. **No incluye** la generación determinista.
- **Preview y commit.** 20 muestras por pasada; cada muestra espera al siguiente
  `requestAnimationFrame` y compone dentro de él. La cifra es **latencia
  visible**, no solo coste de CPU, y está cuantizada al refresco (en 60 Hz el
  mínimo práctico es ~16,7 ms). El coste de CPU se registra por separado.
- **Paneo.** Tres pasadas de 1.200 ms con `requestAnimationFrame`, dos frames de
  calentamiento y 72 frames por pasada; se calcula p95 y fps.
- **Deshacer.** Sobre el documento de 2.000 operaciones, cinco ciclos de
  deshacer/rehacer por estrategia y pasada. Canvas 2D mide `layer-replay`,
  `dirty-replay` y `region-snapshot`; WebGL2 mide `dirty-replay` (el snapshot de
  región es una estrategia de Canvas 2D).
- **Exportación.** Una vez por pasada y motor: PNG 1x/2x/4x y SVG, en memoria.
  A 4096, el 4x se rechaza por el tope de 40 MPx antes de asignar memoria.
- **Memoria.** Dos lecturas: la estimación del motor (capas + atlas + historial)
  y el muestreo del proceso completo con `app.getAppMetrics()` durante el
  benchmark (32–91 muestras por combinación). El pico del proceso incluye
  Chromium, la GPU, tres pasadas con creación/destrucción de motores y las
  exportaciones; **es una referencia del benchmark, no un presupuesto del
  editor**.
- **Layout y accesibilidad.** `layout.json` recoge 1024/1280/1600 px ×
  Claro/Oscuro, el rail plegado a 1280, el desbordamiento, axe, foco y
  movimiento reducido.
- **Repetición.** Cada combinación motor + tamaño tiene tres pasadas y se
  agrega con mediana y p95. Las tablas de este documento usan esas agregaciones;
  no son un único informe aislado.

## 3. Entorno

| Dato | Valor |
|---|---|
| Sistema | Windows, ARM64 (`win32/arm64`) |
| Aplicación | 0.1.0 |
| Electron | 45.3.4 |
| Chromium | 156.0.8078.100 |
| Node | 24.22.3 |
| GPU | ANGLE (Qualcomm Adreno X2-45, D3D11) |
| WebGL2 | Disponible (`webgl2-probe-*.json`) |
| Viewport de medida | 960×540 |
| Documentos | 2048×1152 y 4096×2304 |
| Ventana de layout | 1024×700, 1280×800 y 1600×900 |

El entorno se repite dentro de cada `benchmark-*.json`; no se envía ningún dato
a un servicio externo.

## 4. Resultados

### 4.1 Carga e interacción

| Métrica | Canvas 2D 2048 | Canvas 2D 4096 | WebGL2 2048 | WebGL2 4096 |
|---|---:|---:|---:|---:|
| Carga de 5.000 (mediana, ms) | 147,9 | 194,0 | 225,4 | 436,2 |
| Preview p95 (ms) | **48,9** | **125,4** | **17,8** | **18,9** |
| Preview máximo (ms) | 537,2 | 2.449,5 | 48,4 | 22,9 |
| Commit p95 (ms) | 18,3 | 18,0 | 18,5 | 18,1 |
| Paneo p95 (ms) | 18,15 | 18,05 | 17,00 | 18,04 |
| Paneo (fps) | 59,83 | 58,15 | 59,86 | 59,88 |
| Long tasks | 0 | 0 | 0 | 0 |

Canvas 2D no sostiene el preview: a 2048 el p95 es 48,9 ms y a 4096 125,4 ms,
con picos de 0,51–0,54 s y 2,45–2,52 s. WebGL2 mantiene el preview en 17,8/18,9 ms p95 y
el paneo en 59,86/59,88 fps, con 0 long tasks; Canvas 2D baja a 59,83/58,15 fps.
El preview de WebGL2 (17,8–18,3/18,9–21,0 ms p95 en las dos corridas del 02/12)
y el commit (17,4–18,5 ms) superan el umbral blando de 16,7 ms por la
cuantización de `requestAnimationFrame`; el coste de CPU es ≤0,7 ms. La variación
entre corridas es Canvas 2D 42,3–48,9/122,0–125,4 ms, WebGL2 17,8–18,3/18,9–21,0
ms y carga 137,7–147,9/194,0–265,6/225,4–226,5/356,3–436,2 ms.

### 4.2 Deshacer con 2.000 operaciones

| Estrategia | Canvas 2D 2048 | Canvas 2D 4096 | WebGL2 2048 | WebGL2 4096 |
|---|---:|---:|---:|---:|
| `dirty-replay` (p95, ms) | 1,66 | 1,40 | 1,08 | 2,12 |
| `region-snapshot` (p95, ms) | 0,33 | 0,60 | — | — |
| `layer-replay` (p95, ms) | 7,70 | 7,93 | — | — |

La evidencia QA da dirty-replay 1,1–2,1 ms, snapshot 0,3–0,6 ms y replay completo
7,7–8,0 ms en las dos corridas del 02/12; la corrida del 01/12, más conservadora,
dio 1,90/2,83 ms (dirty), 1,35/1,13 ms (snapshot) y 14,13/15,09 ms (layer). El
snapshot consume memoria y exige presupuesto y evicción; el replay completo sigue
por debajo de un frame. El índice espacial es una rejilla de 256 px sobre los
`bbox` derivados en memoria.

### 4.3 Documento

| Escena | Operaciones | JSON a 2048 (bytes) | Tamaño |
|---|---:|---:|---:|
| `strokes-1k` | 1.000 | 283.697 | 284 kB |
| `strokes-2k` | 2.000 | 571.266 | 571 kB |
| `strokes-5k` | 5.000 | 1.432.079 | 1,43 MB |
| `stamps-10k` | 10.080 | 1.692.314 | 1,69 MB |

A 4096, los mismos documentos crecen hasta 288.281/580.248/1.455.248/1.701.624
bytes (≈1–2 %), también por debajo de 8 MiB. El límite de **8 MiB** del documento
de mapa deja margen sobrado. La escena de
10.000 sellos incluye 60 pinceles, 12 caminos y 8 etiquetas; la de 5.000 incluye
800 sellos, 250 caminos y 150 etiquetas. **La combinación simultánea de 5.000
trazos + 10.000 sellos no se ejecutó**: la suma aritmética de ambos JSON ronda
3,1 MB, pero no es una medición de rendimiento ni de memoria.

### 4.4 Exportación

| Exportación | Canvas 2D 2048 | WebGL2 2048 | Canvas 2D 4096 | WebGL2 4096 |
|---|---:|---:|---:|---:|
| PNG 1x (ms) | 69,8 | 94,0 | 250,0 | 325,9 |
| PNG 2x (ms) | 279,5 | 346,6 | 738,4 | 954,4 |
| PNG 4x (ms) | 813,2 | 917,3 | Bloqueado (151 MPx) | Bloqueado (151 MPx) |
| SVG (ms) | 1.308,9 | 2.458,2 | 5.473,6 | 9.616,4 |
| SVG (MB) | 1,68 | 3,80 | 4,37 | 11,85 |

A 2048, el PNG 4x son 37,7 MPx y tarda 0,92 s de mediana en WebGL2 (0,92–0,94
entre corridas; menos de 1,2 s en las pasadas); a 4096, el 4x son 151 MPx y se
bloquea con motivo visible antes de asignar memoria. El SVG usa WebP q=0,90 por
capa y texto vectorial; el de 4096 cabe en 16 MiB pero tarda 9,62 s como
referencia. **PNG sigue siendo PNG y SVG sigue siendo SVG**, sin archivos
temporales ni IPC.

### 4.5 Memoria

| Motor y tamaño | Motor total / pico | Proceso base | Proceso pico | Proceso después | Delta pico | GPU pico |
|---|---:|---:|---:|---:|---:|---:|
| Canvas 2D 2048 | 60 / 69 MB | 623 MB | 2.149 MB | 1.792 MB | 1.524 MB | 1.509 MB |
| Canvas 2D 4096 | 222 / 258 MB | 833 MB | 3.581 MB | 2.158 MB | 2.990 MB | 2.738 MB |
| WebGL2 2048 | 69 / 78 MB | 736 MB | 3.621 MB | 2.090 MB | 3.053 MB | 2.325 MB |
| WebGL2 4096 | 258 / 294 MB | 1.005 MB | 4.139 MB | 2.316 MB | 3.424 MB | 2.820 MB |

La estimación del motor es capas + atlas + historial; el pico del proceso es el
working set del benchmark completo (tres pasadas, creación/destrucción de
motores y exportaciones), **≈2,2–4,1 GB** entre las cuatro matrices. «Delta
pico» es la diferencia entre la suma de picos por proceso y la base; «GPU pico»
es el proceso GPU. **No se debe presentar como
consumo del editor**: a 2048 WebGL2 también llega a 3,6 GB por ese muestreo. El
dato que acota el MVP es el motor (60–78 MB a 2048) y el pico de 4096 (4,1 GB),
que junto con el coste y la experiencia descarta 4096; WebGL2 a 4096 es viable en
rendimiento (59,88 fps, 18,9 ms de preview).

### 4.6 Verificación

- **QA: PASS (2026-12-02)**, con **0 checks missing** en las cuatro matrices de
  benchmark.
- Typecheck, lint, build, **1.316** pruebas unitarias, **450** de componentes y
  **299** de integración en verde.
- E2E de `tests/e2e/raster-spike.spec.ts` (retirado el 2026-12-03 en #168)
  **7/7**: ruta interna y fuera de
  rail/paleta/`lastView`; carga y cuatro herramientas; layout/temas/axe/foco/
  movimiento reducido; y las cuatro matrices de benchmark (Canvas 2D/WebGL2 ×
  2048/4096).
- Layout final de **11 filas**: 1024/1280/1600 × Claro/Oscuro expandido y
  plegado en 1024/1600 × ambos temas y 1280 Claro; lienzo 671×377, 614×345 y
  863×485 px; sin scroll horizontal; axe con **0 críticos y 0 graves** en todas
  las filas, en anotaciones, 4096 bloqueado y ejecución; **31/31** paradas de
  foco; `motion.loops=[]`; `measure[].noOverlap=true` y `focusOnStop=true` a
  1024/1280/1600; aside apilado a 1024; orden de controles DOM/visual coincidente.
- WebGL2 disponible en ANGLE/Adreno X2-45. El E2E comprueba además que el
  laboratorio no escribe en `lastView` y no aparece en la paleta. El manual y el
  CHANGELOG no se tocan porque la herramienta es interna y no visible.
- El estado de error no se fuerza en E2E: se cubre con prueba de componente y
  queda registrado en `layout.json.notCovered.error`.

## 5. Comparación y decisión

| Criterio | Canvas 2D | WebGL2 |
|---|---|---|
| Preview / commit (p95) | Preview 42,3–48,9/122,0–125,4 ms y picos de 0,51–0,54/2,45–2,52 s; commit 18,0–18,3 ms | Preview 17,8–18,3/18,9–21,0 ms; commit 17,4–18,5 ms |
| Paneo | 59,83/58,15 fps | 59,86/59,88 fps |
| Memoria del motor | 60/222 MB | 69/258 MB |
| Complejidad | Menor; seis canvas offscreen | Mayor; shaders, atlas, instancing y triangulación |
| Requisito de plataforma | Canvas 2D | WebGL2, ya exigido por MapLibre 6 |
| Exportación | PNG/SVG en memoria | PNG/SVG en memoria; SVG con WebP q=0,90 |

**Se elige WebGL2 nativo, sin PixiJS.** Canvas 2D queda como referencia y
laboratorio. El editor de mapas ya exige WebGL2 por MapLibre, así que el editor
raster no añade un requisito nuevo; a cambio, obtiene el margen de rendimiento
que Canvas 2D no tiene. No se añade PixiJS porque WebGL2 nativo cubre instancing,
atlas, caminos triangulados y capas offscreen sin una dependencia ni una capa de
abstracción adicional. **WebGL2 a 4096 es viable en rendimiento** (18,9–21,0 ms
de preview y 59,86–59,88 fps), pero el pico de proceso de ≈4,1 GB y el coste lo
dejan fuera del MVP; **3072 no se midió**.

El **documento determinista** es la fuente de verdad y el raster por capa es
caché. El **deshacer** es dirty-replay con índice espacial; el snapshot de
región acotado queda como respaldo. Las **etiquetas e iconos** son overlay
DOM/SVG editable y se rasterizan solo al exportar PNG; en SVG se emiten como
`<text>` escapado. La **exportación** es en memoria y PNG sigue siendo PNG.

## 6. Límites y residuales

| Límite | Evidencia | Tratamiento |
|---|---|---|
| 4096 fuera del MVP | Pico de proceso de ≈4,1 GB, motor de 258–294 MB, preview de Canvas 2D de 125,4 ms y coste; WebGL2 sí es viable en rendimiento (18,9–21,0 ms, 59,86–59,88 fps) | No se ofrece; se medirá y optimizará antes de abrirlo |
| 3072 sin medir | No hay informe de 3072 | No se declara soportado; medir antes de ofrecerlo |
| Preview de WebGL2 17,8–21,0 y commit 17,4–18,5 ms | Cuantización de `requestAnimationFrame`; CPU ≤0,7 ms; Canvas 2D 42,3–48,9/122,0–125,4 ms | Aceptado como latencia visible de uno o dos frames; no es un NO-GO |
| Pico del proceso de ≈2,2–4,1 GB | Benchmark con tres pasadas y exportaciones | Referencia, no presupuesto del motor; medir una sesión real en v4 |
| SVG con WebP q=0,90 | 3,80/11,85 MB; 2,46/9,62 s | Pérdida aceptada en el raster; el texto es vectorial; 4096 fuera del MVP |
| PNG 4x de 2048 en 0,92 s | La UI queda en `loading` durante la exportación | Aceptado para exportación puntual; 4096 bloqueado por 40 MPx |
| Pintura solo con ratón | El teclado cubre pan/zoom y controles | Deuda de accesibilidad para v4 |
| Escena combinada 5.000 + 10.000 sin medir | Los JSON suman ~3,1 MB, pero no se ejecutó | Medir en v4 antes de prometer la combinación |
| Prototipo retirado | Vivió en `src/renderer/raster-spike/` y la página interna | Retirado el 2026-12-03 en **#168**; el código queda en el historial de git |
| Persistencia y conversión v3→v4 | Fuera del alcance del spike | Implementación y ADR propios en v4 |

No se guardan píxeles como fuente, no hay migración SQL, no se toca `maps` y no
hay cambios visibles en el producto.

## 7. Veredicto

**GO condicional con límites.** WebGL2 nativo es el motor del futuro editor
raster a 2048 px: preview y commit en uno o dos frames visibles, paneo a ~60 fps,
0 long tasks, documento determinista muy por debajo de 8 MiB y deshacer barato.
Los informes automáticos dan `conditional-go` en las cuatro matrices porque los
umbrales blandos de 16,7 ms se miden sobre latencia visible cuantizada por
`requestAnimationFrame`, no porque el motor falle. **4096 no entra en el MVP por
el pico de proceso (≈4,1 GB) y el coste**, aunque WebGL2 sea viable en rendimiento
a 4096 (18,9–21,0 ms de preview y 59,86–59,88 fps); **3072 no está validado**.

El producto v3 sigue siendo el editor vectorial con MapLibre y Terra Draw. Este
spike y su ADR fijan la dirección del editor raster; no lo implementan, no
convierten mapas y no cambian el manual ni el CHANGELOG. El laboratorio se
retiró el 2026-12-03 en **#168** al abrir la fase v4; su código queda en el
historial de git.

## 8. Plan B

Si WebGL2 no cumpliera en el equipo objetivo, el plan B es un editor por capas
**WebP** con un **IPC de assets** para leer y escribir las capas. **No se
activa.** Si se activara, exigiría un ADR nuevo y no se abriría la fase v4 con
este motor. La opción se documenta para no improvisar si el hardware de
referencia cambia.

## 9. Referencias

- Issue: #161, épica #160; retirada: #168.
- [`tasks/task-issue-161.json`](../../tasks/task-issue-161.json)
- [`docs/adr/0038-motor-lienzo-raster.md`](../adr/0038-motor-lienzo-raster.md)
- [`docs/adr/0033-spike-mapas-m2-01.md`](../adr/0033-spike-mapas-m2-01.md):
  precedente de método y umbrales.
- El prototipo, su contrato UI y su spec E2E se retiraron el 2026-12-03 en #168 y
  solo pueden consultarse en el historial de git (`src/renderer/raster-spike/`,
  `tests/e2e/raster-spike.spec.ts` y el contrato UI del laboratorio).
- `test-results/qa-161/benchmark-{canvas2d,webgl2}-{2048,4096}.json`,
  `layout.json` y `webgl2-probe-*.json` (ignorados por git).
- [`docs/arquitectura.md`](../arquitectura.md), §2.23.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-062.
