# Contrato UI/UX — Laboratorio raster del spike #161

> **Vinculante; no implementa código.** Issue #161, plan
> `tasks/task-issue-161.json`. Método: [spike M2-01](../mapas/spike-m2-01.md).
> Sistema v2, **sin tokens nuevos**.

## 1. Pantalla

Interno solo por `#/internal/raster-spike`; fuera de rail, paleta, `lastView`,
búsqueda, manual y CHANGELOG. Sin SQL/IPC/red/telemetría/assets; datos en
memoria. Compara Canvas 2D/WebGL2; **no es producto**; dibujo con ratón (límite).
Página ≤96 rem; rail expandido: 736/992/1312 px.

| Región | 1024×700 | 1280×800 | 1600×900 |
|---|---|---|---|
| Banner | completo, 1–2 líneas | ídem | ídem |
| Controles | 2 filas lógicas; envuelve (≤3 líneas) | 2 filas | 2 filas |
| Lienzo | 736×378 (imagen 672×378) | 656×432 (imagen 656×369) | 976×486 (imagen 864×486) |
| Aside | **se apila debajo** | 320, scroll | 320, scroll |

- **Breakpoint único 1200:** ≤1199 apila; ≥1200 lienzo `1fr` + aside. A 1024×700
  scroll vertical, nunca horizontal; lienzo `clamp(20rem,54vh,38rem)`, 16:9.
- **Banner:** badge «Laboratorio interno», texto «No es una función del
  producto» y salida «Volver a Inicio»; `--warning-surface`, regla `--warning`,
  texto `--fg`.
- Aside = un solo scroll (Métricas y Anotaciones); a 1024 sin scroll interno.
  Marco: `--surface-sunken`, `--border-strong`, foco 2+2.
- **Escena vacía:** placa «Lienzo vacío. Carga un dataset o dibuja con el
  pincel»; desaparece con la primera operación. Reutiliza `Panel`, `Badge`,
  `EmptyState` y `SelectField`.

## 2. Controles

| Control | Comportamiento |
|---|---|
| **Motor** | Canvas 2D por defecto; WebGL2 como opción, deshabilitada «(no disponible)» si falta el contexto, con ayuda; cambiarlo limpia historial/métricas. |
| **Resolución** | 2048 (2.048×1.152) / 4096 (4.096×2.304); cambiarla limpia escena, historial y métricas. |
| **Dataset** | 1k/2k/5k excluyentes (nombre accesible «1.000/2.000/5.000 trazos»; escena determinista con terreno, agua, bosque, montaña, camino, etiqueta); «10k sellos» aditivo («10.000 sellos»); cargar sustituye escena e historial. |
| **Ejecutar benchmark** | 3 pasadas; `loading` + Detener; bloquea mandos y puntero; detener = «cancelada». |
| **Herramientas** | Pincel · Sello · Camino · Etiqueta; toggles `aria-pressed`, activo `--selection`/`--accent`, hover `--surface-raised`. |
| **Historial** | Deshacer, Rehacer, Limpiar; no cubren la carga de dataset. |
| **Exportar** | PNG 1x/2x/4x y SVG en memoria; **4x deshabilitado si >40 MPx** (4096 = 151) con motivo visible. |
| **Limpiar** | Sin diálogo, reversible y anunciado. |

Estados: `idle` activo; `loading` `aria-busy`; `running` solo Detener; `done`
valores + veredicto; `error` `role="alert"` + Reintentar; `unsupported` motor
deshabilitado; WebGL2 perdido = error.

## 3. Interacción y accesibilidad

- **Pincel:** anillo doble (2 px `--surface-raised`, 1 px `--fg`), preview y
  commit al soltar (1 paso). Sello: clic. Camino: clics + Intro/doble clic, Esc.
  Etiqueta: popover con campo; foco al lienzo.
- **Vista:** rueda = zoom al puntero; Espacio+arrastrar o botón central = paneo;
  flechas panean; +/- zoom; 0 encuadra; botones de vista abajo a la derecha.
- **Teclado:** 1–4 herramientas, Ctrl+Z/Ctrl+Shift+Z, Esc; foco 2+2 px; orden
  banner→controles→lienzo→vista→métricas→anotaciones. Al ejecutar, foco a
  Detener; al terminar, vuelve a Ejecutar.
- **Lienzo:** `<canvas role="img" tabindex="0">` con `aria-describedby` al
  resumen (terreno, agua, N sellos, M trazos, K etiquetas). Riesgo: `role="img"`
  no es widget; flechas solo con foco y vista también en botones.
- **Anuncios:** `role="status" aria-live="polite"` junto a Ejecutar, por pasada;
  error `role="alert"`; reduced-motion sin animación.

## 4. Temas

Solo roles semánticos v2 existentes; sin overrides ni tokens nuevos. AA
verificado en el sistema para Claro y Oscuro; insignias con texto. **Escena =
contenido:**
constantes de la paleta (Canvas/WebGL no leen CSS), idénticas en ambos temas.
Terreno `#e8dfc8`, agua
`#a9c2cc` (detalle `#4c6672`), bosque `#2e5b45`, montaña `#626a64`, camino
`#8c6d2f`, etiqueta `#222723` + halo `#fbfaf7`. Bosque/montaña/camino sobre
terreno 5,86/4,20/3,64:1; detalle sobre agua 3,27:1; etiqueta sobre halo 14,55:1.
**Cursor:** exterior `--surface-raised`, interior `--fg`, 15,19:1 en Claro y
13,82:1 en Oscuro; sobre terreno/agua/bosque uno supera 3:1 (11,44/8,16/>7).

## 5. Métricas

3 columnas (Métrica | Mediana | Estado), `--font-mono`/`tabular-nums`; umbral bajo
la métrica. **Sin cifras inventadas:** `—`/«Pendiente» hasta medir; previa =
«Obsoleta». Veredicto fijo al pie del panel (`GO`/`GO condicional`/`NO-GO`), con
color y motivo, visible sin desplazar la tabla.

| Métrica | Umbral |
|---|---|
| Motor/renderer · Resolución | Referencia |
| Carga 5.000 | ≤2.000 ms (4096 ≤5.000) |
| Commit p95 | ≤16,7 ms (4096 ≤33) |
| Paneo p95 · fps | ≤16,7 ms · ≥59 fps |
| Long tasks | 0 |
| Memoria pico | ≤800 MB/1,3 GB total; ≤300/600 MB incremental |
| JSON 2.000 | ≤8 MiB |
| Deshacer p95 (2.000) | ≤16,7 ms |
| PNG 1x · 2x · 4x | ≤2.000 ms · ≤5.000 ms · ≤10 s y ≤40 MPx (4x solo 2048) |
| SVG | ≤16 MiB |

`pass` Cumple · `fail` Falla · `pending` Pendiente · `reference` Referencia. GO
con todo en umbral; GO condicional si falla un umbral no duro; NO-GO con <30 fps,
>1 GB incremental, deshacer >100 ms en las tres estrategias o JSON >16 MiB.

## 6. Anotaciones, exportación y textos

- **Anotaciones:** etiquetas en DOM/SVG, rasterizadas al exportar; panel con
  recuento y `ul` de filas-botón que centran y marcan, sin truncar (120
  caracteres sin espacios). Vacío: «No hay etiquetas. Usa Etiqueta y haz clic en
  el lienzo».
- **Exportación:** `loading` + línea local `role="status"` con tamaño y ms; error
  `role="alert"` + Reintentar; sin toast global, rutas ni base.
- **Claves** en `messages/es.ts`, tipadas; añadir `'raster-spike'` a `AppView`,
  `internal-views.ts` y el catálogo, no a `lastView`, paleta ni búsqueda.
  `shell.views['raster-spike'] = 'Laboratorio raster'`; `rasterSpike` agrupa
  `banner`, `controls{engine,resolution,dataset,tools,history,view,run,stop,
  running}`, `canvas`, `metrics{title,lead,download,stale,columns,rows,status,
  verdict}`, `annotations`, `export`, `states` y `live`; `metrics.rows` = §5.
  Claves de control: `engine{label,canvas2d,webgl2,unavailable,hint}`,
  `resolution{label,r2048,r4096}`, `dataset{label,strokes(n),stamps,loading(s)}`.

Vinculantes: `banner.text` «Herramienta de medición. No es una función del
producto; no guarda datos.»; `export.blocked` «PNG 4x no disponible a 4.096 px:
151 MPx supera el tope de 40 MPx.».

## 7. E2E, criterios y límites

Los nombres siguientes son valores de `data-testid`; los `data-*` viven en la
raíz y el lienzo.

- Raíz `data-testid="raster-spike"` + `data-engine|resolution|benchmark|verdict|
  dataset|stamps|webgl2|export|stale`; lienzo `data-testid="raster-spike-canvas"`
  + `data-zoom|strokes|stamps|labels`; `raster-spike-{engine,resolution,dataset-1000|2000|5000,
  stamps-10000,run,stop,tool-brush|stamp|path|label,undo,redo,clear,zoom-in|out|
  fit,export-png-1x|2x|4x,export-svg}`; `raster-spike-metric-<clave>` +
  `data-status`; `raster-spike-verdict`; `raster-spike-annotation` +
  `data-annotation-id|selected`; `raster-spike-live`. Playwright usa rol + nombre.
- **Criterios:** (1) `scrollWidth <= innerWidth` a 1024/1280/1600, rail expandido
  y plegado, ambos temas, sin `overflow-x:hidden`; (2) ningún texto esencial
  truncado; (3) axe sin críticos, foco 2+2, todo salvo dibujar por teclado; (4) un
  `aria-live`, un anuncio por pasada, movimiento reducido; (5) nada invisible;
  (6) 4x deshabilitado solo a 4096 y con motivo visible.

**No objetivos:** persistencia, documento v4, conversión v3, assets, manual,
CHANGELOG, E2E de producto, móvil/táctil y cualquier superficie visible fuera del
hash interno.

## 8. Addendum de revisión UI/UX (2026-12-01)

Revisión del resultado implementado en `#/internal/raster-spike`. Este addendum
prevalece sobre §1, §4 y §5 en lo que sigue; no cambia el alcance ni el método
del spike.

### 8.1 Memoria del motor ≠ pico del proceso

La fila `memory` muestra `estimateBenchmarkMemory`: memoria declarada por el
motor + delta de heap + buffer de exportación. **No es el pico del proceso**
(Chromium, GPU y buffers de exportación), que la evidencia E2E mide con
`app.getAppMetrics()` y guarda en `test-results/qa-161/benchmark-*.json`.

- `metrics.rows.memory` → **«Memoria del motor (pico)»**.
- Valor → **«Pico {bytes} · Incr. {bytes}»**; los dos números dejan de ser
  anónimos.
- `metrics.thresholds.memory` → **«≤800 MB/1,3 GB del motor; ≤300/600 MB
  incremental»**.
- Nota visible bajo la tabla o en `metrics.lead`: **«No es el pico del proceso:
  Chromium, GPU y buffers de exportación se miden en la evidencia E2E, no en
  este panel.»**

El veredicto no puede usar esta fila como prueba de que el proceso cabe en el
presupuesto. La exclusión de 4096 del MVP se apoya en el pico del proceso y en
el p95 de preview de Canvas 2D de la evidencia E2E, no en el valor del motor.

### 8.2 Copy de métricas y veredicto

- `metrics.columns.median` → **«Valor»** (o «Medida»). La tabla mezcla medianas
  (carga, memoria, JSON, PNG) con p95 (preview, commit, paneo, deshacer); un
  encabezado «Mediana» sobre un p95 es incorrecto.
- `rows.preview` y `rows.commit` mantienen el sufijo **p95** y el umbral
  «frame …; CPU aparte»; el valor sigue siendo «{frame} · CPU {cpu}».
- `verdict` incluye **motivo visible y textual**, con el color del veredicto:
  - `conditional-go`: **«Fallan umbrales blandos de latencia (p95 de frame y
    preview); ningún límite duro. El motor no es inviable.»** Si se puede
    derivar, enumerar las filas en `fail` en lugar de la frase genérica.
  - `go`: «Todas las comprobaciones dentro de umbral.» `no-go`: «Se superó un
    límite duro.» `pending`: «Sin medición vigente.»
- `metrics.referenceValue` no repite el motor: Canvas 2D → **«Canvas 2D ·
  2.048 × 1.152»**; WebGL2 → **«WebGL2 · ANGLE · <modelo corto> · 2.048 ×
  1.152»**. El renderer completo de ANGLE (decenas de caracteres; p. ej.
  Qualcomm Adreno) queda solo en el JSON del informe y no puede ocupar media
  tabla a 320 px.
- `annotations.count`: singular/plural real («1 etiqueta» / «N etiquetas»).

### 8.3 Veredicto visible y medición en marcha

- **Veredicto:** a ≥1200 el pie del panel no puede quedar al final del scroll
  del aside. El bloque `verdict` (etiqueta, valor y motivo) se fija al borde
  inferior del aside (`position: sticky; bottom: 0`) mientras el panel de
  métricas está en vista, o se duplica como banda compacta bajo el título. Debe
  verse **sin desplazar la tabla** y conservar color + texto; reservar
  `padding-block-end` para que la última fila no quede tapada.
- **Detener siempre visible:** la superficie de medición
  (`position: fixed`, `z-index: 60`, fondo `--surface-raised`) tapa el control
  Detener y el estado `aria-live` a 1024 y 1280, y roza el tercio izquierdo del
  control a 1600. Añadir una barra de medición dentro del contenedor de la
  superficie, con «Pasada X de 3», el estado y **Detener**; o anclar la
  superficie al marco 16:9 del lienzo. El foco de Detener debe verse (2+2) y ser
  operable con ratón y teclado. No introducir un z-index fuera de la escala del
  sistema.

### 8.4 Accesibilidad

- **`aria-busy`:** hoy está en la raíz y en la sección de controles, ancestros
  del `role="status"`. Un `aria-busy` ancestro puede retener los cambios del
  live region hasta que termina la ejecución; se pierden los anuncios de
  pasada. Quitarlo de la raíz y de cualquier ancestro del live region; si se
  conserva, aplicarlo solo al panel de métricas o al marco del lienzo.
- **Orden de tabulación:** el grid recoloca los grupos (a 1024 Ejecutar queda
  en la fila 1 y Exportar en la 3; a 1280 Exportar en la 1 y Ejecutar en la 2)
  mientras el DOM va Motor → Resolución → Dataset → Herramientas → Historial →
  Ejecutar → Exportar. Unificar orden visual y DOM en todos los anchos (Motor,
  Resolución, Dataset, Exportar, Herramientas, Historial, Ejecutar) o dejar de
  reordenar con grid.
- **Atajos:** `controls.tools.hint` («Atajos 1–4…») existe y no se renderiza;
  el `title` de cada botón no es accesible. Mostrar la ayuda bajo Herramientas.
- **Anotaciones:** la fila seleccionada se marca solo con borde/fondo; exponer
  `aria-current="true"` además de `data-selected`.
- **Región:** `div.wc-raster-spike__metrics[role=region]` no tiene nombre
  accesible; quitarlo (ya está dentro del `Panel`) o nombrarlo.
- **Escena:** el anillo doble funciona en ambos temas; documentar los valores de
  Oscuro. Corregir en §4 «etiqueta sobre halo 15,19:1» → **14,55:1** (15,19 es
  `--fg` sobre `--surface-raised`).

### 8.5 Layout menor y evidencia

- **Altura del lienzo:** el marco solo tiene `max-block-size: 38rem`; a
  1600×900 mide 525 px (>54vh) y los controles de vista quedan al borde
  inferior. Si se mantiene el `clamp(20rem,54vh,38rem)`, limitar el ancho del
  marco (`54vh × 16/9`) o actualizar la tabla de §1.
- **Evidencia pendiente (2026-12-01):** `layout.json` solo mide rail plegado a 1280/Claro;
  faltan 1024/1600 y Oscuro, y una captura del aside apilado a 1024. axe se
  ejecutó en vacío y con dataset, pero no en 4096 bloqueado, anotaciones, error
  ni ejecución. Completar la matriz antes de cerrar el spike.

> **Nota de cierre (2026-12-02).** La matriz final de `layout.json` cubre 11
> filas (1024/1280/1600 × Claro/Oscuro expandido; plegado en 1024/1600 × ambos
> temas y 1280 Claro), con aside apilado a 1024, axe 0 en anotaciones, 4096
> bloqueado y ejecución, 31/31 paradas de foco y `motion.loops=[]`. El estado de
> error no se fuerza en E2E: se cubre con prueba de componente y queda en
> `layout.json.notCovered.error`.
>
> **Cierre del ajuste de grid (2026-12-02).** Los controles usan 12 columnas:
> **3 filas a 1024** y **2 filas a 1280/1600**, con orden DOM/visual idéntico
> (Motor, Resolución, Dataset, Exportar, Herramientas, Historial, Ejecutar),
> `layout.json.rows[].controlOrder.rows` = 3/2/2, sin overflow horizontal,
> axe 0/0 y lienzo 16:9. El último hallazgo de layout queda cerrado y la
> revisión UI/UX es **PASS**.
