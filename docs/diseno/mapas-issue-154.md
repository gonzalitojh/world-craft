# Contrato UI/UX — #154 «Mapas M2-02b: editor base, capas y autoguardado»

> **Issue:** #154 — sub-issue de #81 (M2-02b).
> **Fecha:** 2026-11-28.
> **Estado:** contrato de diseño **vinculante para `tdd-ddd-architect`**. No
> implementa código ni CSS de producción; fija layout, componentes, estados,
> tokens, textos y criterios de aceptación visual.
> **Base:** [ADR 0034](../adr/0034-editor-mapas-m2-02.md) y el plan aprobado de
> `task-architect` en `tasks/task-issue-154.json` (decisiones 1–12, en especial
> documento/estilo v2, visibilidad persistida, capa como familia geométrica,
> exportación solo de capas visibles, autoguardado con revisión e historial con
> confirmación al soltar).
> **Antecedente:** [contrato de #153](mapas-issue-153.md) — se heredan el lienzo,
> las placas opacas, los roles de capa, el panel de capas y la captura explícita
> de miniatura. **Este contrato sustituye** las partes del visor que dejan de
> ser ciertas: «Editar» previsto, «La visibilidad no se guarda» y el texto que
> promete el editor «en una próxima versión».
> **Sistema:** [sistema de diseño v2](sistema-de-diseno.md) (tokens reales de
> `src/renderer/styles/tokens/*.css`, componentes de
> `src/renderer/components/*`). El laboratorio `maps-spike` no se reutiliza.

## 0. Resumen y principios

La pantalla `map` deja de ser un visor y pasa a ser el **editor base de
producto**: un tablero de cartógrafo con el mapa como superficie principal, una
regla de instrumentos arriba, una pila de capas a la derecha y el estado de
guardado siempre a la vista.

1. **El mapa manda.** El lienzo ocupa el espacio restante y no se encierra en
   tarjetas. La interfaz se retira; no hay overlays de texto sobre el mapa.
2. **Una sola fuente de verdad visible.** El documento en memoria manda. La UI
   nunca insinúa que un borrador está guardado: mientras se dibuja, la barra de
   estado distingue «borrador» de «documento guardado».
3. **Instrumentos, no botones de app web.** La barra es una banda de
   instrumentos con grupos separados por filetes de 1 px, herramientas como
   conmutadores y pulsación con arena y filete de acento; nada de gradientes,
   sombras en la banda ni botones de colores.
4. **Nada de colores libres.** Los colores de capa son roles cerrados
   (`moss`, `ochre`, `prussian`, `danger`) resueltos con `--entity-*`; sin hex en
   el documento ni en la UI.
5. **Dos temas, una identidad.** El editor usa solo roles semánticos; no se
   añaden tokens globales ni overrides `[data-theme]` salvo que una pareja nueva
   lo exija, y en ese caso con selectores agrupados.
6. **Escritorio puro.** Ratón y teclado, ventana mínima 1024×700, sin drawer, sin
   gestos táctiles y sin puntos de ruptura móviles. El panel se pliega, no se
   desliza.
7. **Accesible por defecto.** Foco visible, teclado completo, nombres accesibles
   en cada icono, regiones vivas moderadas y `prefers-reduced-motion`.
8. **Honestidad de alcance.** Etiquetas, snap, medida, escala, leyenda y fondo
   raster no existen todavía: no se muestran controles deshabilitados de esas
   funciones. El SVG se declara sin etiquetas.

---

## 1. Alcance de la pantalla y deltas sobre #153

### 1.1 Ruta y entrada

- Sigue siendo `world → maps → map`; no hay ítem de Mapas en el rail ni deep
  link. La barra superior sigue mostrando el nombre del mundo.
- `MapViewerPage`/`MapViewerView` se convierten en el editor; **no se conserva
  el visor**. El chunk sigue cargándose con `lazy()` y ahora incluye Terra Draw.
- Al abrir, se cargan documento, estilo y bounds; el encuadre inicial respeta
  `bounds` y, si no existe, encuadra las capas visibles (misma regla que #153).

### 1.2 Deltas obligatorios

| Elemento de #153 | Cambio en #154 |
|---|---|
| Botón «Editar» deshabilitado + insignia «Previsto» + `plannedHint` | **Se elimina**. La pantalla ya edita. |
| Nota «La visibilidad no se guarda.» | **Se elimina.** La visibilidad se persiste (D3) y es una operación con historial; el panel explica el efecto de ocultar y bloquear. |
| Placa de vacío «El editor de dibujo llegará en una próxima versión.» | **Se sustituye** por el vacío con acción «Empezar a dibujar». |
| Lead y vacío de la lista que prometen el editor «en una próxima versión» | **Se actualizan** para presentar el editor como disponible (§11). |
| Visor con panel de capas de solo lectura | Panel de capas editable: capa activa, visibilidad, bloqueo, renombrar, borrar, crear y reordenar. |
| Menú `⋯` «Acciones del mapa» → miniatura | **Se conserva** (no se retira una función visible ya documentada). |
| Zoom/encuadrar en la barra | Pasan a la barra de instrumentos, junto al resto de la vista. |
| Panel de capas 240/280 px | 240 / 280 / 320 px según ventana, con sección de propiedades debajo. |

### 1.3 Fuera de alcance visible

- Sin etiquetas, snap, alineación, medida, escala, leyenda ni fondo raster
  (#155). No se muestran como deshabilitados.
- Sin edición de propiedades arbitrarias de una feature: solo tipo, capa,
  vértices, coordenadas de punto, duplicar y borrar.
- Sin historial de versiones del mapa, sin marcadores ni vínculos a fichas
  (#82), sin exportación a extensión completa.
- El rectángulo y el círculo se guardan como `Polygon`; la UI **no promete** que
  se recuerde la herramienta con la que se dibujó.

---

## 2. Composición y layout

### 2.1 Estructura

```text
div.wc-map-editor
├─ header.wc-map-editor__bar
│  ├─ Button ghost «Volver a los mapas»
│  ├─ div.wc-map-editor__identity
│  │  ├─ h2#wc-map-title «Nombre del mapa»        (serif 22 px, sin truncar)
│  │  └─ p.wc-map-editor__meta                    (mono: N capas · M elementos)
│  └─ div.wc-map-editor__bar-actions
│     └─ Menu ⋯ «Acciones del mapa» → «Guardar miniatura con este encuadre»
├─ div.wc-map-editor__toolbar                      (banda de instrumentos)
│  ├─ group «Herramientas de dibujo»   Seleccionar · Punto · Línea · Polígono · Rectángulo · Círculo
│  ├─ group «Historial»                Deshacer · Rehacer
│  ├─ group «Documento»                Guardar · Exportar · Importar
│  ├─ group «Vista del mapa»           Alejar · Acercar · Encuadrar
│  └─ IconButton «Paneles»             (plegar/desplegar el panel derecho)
├─ [banner de conflicto]                           (solo en conflicto)
├─ div.wc-map-editor__body[data-panels="open|closed"]
│  ├─ section.wc-map-editor__stage[aria-labelledby="wc-map-title"]
│  │  ├─ div.wc-map-editor__canvas-frame
│  │  │  ├─ div.wc-map-editor__canvas             (MapLibre + Terra Draw)
│  │  │  └─ div.wc-map-editor__plate              (carga / vacío / todo oculto)
│  │  ├─ div.wc-map-editor__statusbar
│  │  │  ├─ p.wc-map-editor__tool-state            (herramienta, borrador, selección)
│  │  │  ├─ div.wc-map-editor__layer-notice#wc-map-layer-notice
│  │  │  │  (aviso de capa activa oculta/bloqueada, con acción)
│  │  │  └─ div.wc-map-editor__save                (guardado, hora relativa, reintento)
│  │  └─ p.wc-map-editor__help#wc-map-editor-help + Button ghost «Atajos»
│  └─ aside.wc-map-editor__panel#wc-map-editor-panel[aria-label="Capas y propiedades"]
│     ├─ section.wc-map-editor__layers
│     │  ├─ header: h3 «Capas» + p resumen + Button secondary «Nueva capa»
│     │  ├─ p.wc-map-editor__layers-note           («Arriba se pinta encima…»)
│     │  └─ ul.wc-map-editor__layer-list           (scroll propio)
│     └─ section.wc-map-editor__properties         (DisclosureSection, abierta por defecto)
└─ div.wc-map-editor__announcer[aria-live]
```

- **Una sola cabecera de mapa**: nombre + recuento. La hora de guardado vive en
  la barra de estado, no duplicada en la meta.

```text
┌─────────────────────────────────────────────────────────────┐
│ ← Volver   «Costa norte»                          ⋯         │  barra
│            3 capas · 128 elementos                          │
├─────────────────────────────────────────────────────────────┤
│ herramientas │ historial │ documento │ vista │ paneles      │  banda (40)
├─────────────────────────────────────────────────────────────┤
│ ┌───────────────────────────────────┐ ┌───────────────────┐ │
│ │                                   │ │ Capas   [+ Capa]  │ │
│ │              LIENZO               │ │ · Regiones   ⋯    │ │
│ │                                   │ │   candado · 12 ·… │ │
│ │                                   │ │ · Caminos    ⋯    │ │
│ │                                   │ │ ───────────────── │ │
│ │                                   │ │ Propiedades    ▾  │ │
│ │                                   │ │ Activa: …         │ │
│ │                                   │ │ Estilo de capa …  │ │
│ └───────────────────────────────────┘ └───────────────────┘ │
│ Herramienta: Línea · 1 seleccionado    Guardado · hace 12 s │  estado (28+)
│ Flechas: mover…                                   [Atajos]  │  ayuda
└─────────────────────────────────────────────────────────────┘
```

- El panel derecho queda a la derecha del lienzo, no superpuesto. Las placas de
  estado se centran dentro del lienzo y nunca salen de él.
- A 1024, el panel mide 240 px; a 1280, 280; a 1600, 320. El lienzo absorbe la
  diferencia.
- **Sin primaria fija en la cabecera.** En el vacío, la primaria es «Empezar a
  dibujar» de la placa. «Guardar ahora» es una acción secundaria de la banda.
- **Jerarquía editorial**: título serif (`--font-content`), datos en mono
  (`--font-mono`), mandos en la fuente de interfaz (`--font-ui`). Los encabezados
  de capas y propiedades van en serif 16 px; las etiquetas de estilo, en
  `--font-ui` 13 px.

### 2.2 Grid y medidas

```css
.wc-map-editor {
  gap: var(--space-3);
  max-inline-size: 96rem;
  block-size: calc(100dvh - var(--topbar-height) - var(--space-7) - var(--space-9));
  min-block-size: 34rem;
  min-width: 0;
}

.wc-map-editor__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 15rem; /* 240 px */
  gap: var(--space-4);
  flex: 1;
  min-width: 0;
  min-height: 0;
}

@media (min-width: 1280px) {
  .wc-map-editor__body { grid-template-columns: minmax(0, 1fr) 17.5rem; } /* 280 */
}
@media (min-width: 1520px) {
  .wc-map-editor__body { grid-template-columns: minmax(0, 1fr) 20rem; } /* 320 */
}
.wc-map-editor__body[data-panels='closed'] {
  grid-template-columns: minmax(0, 1fr);
}
```

- **El lienzo nunca baja de 480 px de ancho** a 1024 con el rail expandido: por
  eso el panel mide 240 px a 1024 y no 280. Son los 480 px de la columna del
  lienzo; el área dibujable queda en ~474 px por el marco de 2 px + 1 px.
- **El panel no se redimensiona con el ratón** en esta issue: tres anchos fijos
  por ventana + plegado. Un separador arrastrable añadiría un control y una
  persistencia que no aportan valor todavía (decisión D-154-04).
- **Sin `overflow-x` en `body`/`html`.** El único contenedor que puede
  desplazarse en horizontal es el lienzo (paneo interno de MapLibre).
- Altura de la banda de instrumentos: **40 px** (`2.5rem`); botones de 32×32,
  iconos de 20 px.
- Cabecera: mínimo 40 px; crece si el nombre ocupa dos o tres líneas
  (`overflow-wrap:anywhere`, sin ellipsis).
- Barra de estado: `min-block-size:1.75rem`, mono 13 px, `flex-wrap:wrap` con
  hueco de 8/16 px y `flex:0 0 auto` (no encoge; si el aviso envuelve, la
  página gana scroll vertical).
- Ayuda: `--text-sm`, `--muted`, máximo 68ch, una o dos líneas (tres si se
  omite el diálogo «Atajos»), también `flex:0 0 auto`.

### 2.3 Ventana

Medidas reales del shell: rail 240/64 px, barra 56 px, `main` con 32/24/48 px
de relleno (arriba/lados/abajo). Ancho útil = ventana − rail − 48. Alto útil =
alto − 136.

| Ventana | Rail | Útil | Panel | Lienzo ancho | Alto útil | Lienzo alto* |
|---|---|---:|---:|---:|---:|---:|
| 1024×700 | expandido | 736 | 240 | **480** | 564 | ~370 |
| 1024×700 | plegado | 912 | 240 | 656 | 564 | ~370 |
| 1280×800 | expandido | 992 | 280 | 696 | 664 | ~470 |
| 1280×800 | plegado | 1168 | 280 | 872 | 664 | ~470 |
| 1600×900 | expandido | 1312 | 320 | 976 | 764 | ~570 |
| 1600×900 | plegado | 1488 | 320 | 1152 | 764 | ~570 |

\* Alto del lienzo ≈ alto útil − 54 (cabecera) − 12 − 40 (banda) − 12 − 28
(estado) − 32 (ayuda) − 16 (huecos). Con nombre de mapa de dos líneas, resta
~30 px más. **480 px es el ancho** de la columna a 1024, no una promesa de alto:
sin banner el alto ronda **370 px** y con el banner de conflicto el mínimo duro
es **18 rem (288 px)** para no romper la ventana de 700 px.

Comportamiento:

- A **1024**, la banda cabe en una fila con densidad cómoda y nombres
  normales. Si la escala de texto es «grande», envuelve a dos filas (suma 44 px)
  y la página puede desplazarse **en vertical**; nunca en horizontal.
- A **1280** y **1600**, la banda ocupa una fila y el panel gana 40/80 px.
- El panel se pliega con «Paneles» (`aria-expanded`, `aria-controls`); al
  plegarlo el foco permanece en el botón y el lienzo crece. El estado del panel
  es de sesión, no del documento.
- Con `prefers-reduced-motion`, el plegado es instantáneo (sin transición de
  grid).

---

## 3. Banda de instrumentos

### 3.1 Anatomía y estética

- Banda sobre `--surface`, borde inferior de 1 px `--border`, radios
  `--radius-md`, relleno `var(--space-1)`. Grupos separados por filetes
  verticales de 1 px `--border` de 20 px de alto.
- Botón de herramienta: 32×32, radio `--radius-sm`, icono de 20 px y trazo 1,6.
  Reposo transparente; hover `--surface-raised`; activo
  (`aria-pressed="true"`) `--selection` + texto/icono `--fg` + **filete inferior
  de 2 px `--accent`** (forma, no solo color). Foco con el anillo global.
- Herramientas deshabilitadas: icono `--disabled-text`, sin fondo. El motivo
  **nunca** es un tooltip: se explica en la placa del lienzo o en el aviso de
  capa activa.
- El tooltip de cada mando añade el atajo (`Deshacer · Ctrl+Z`); el nombre
  accesible es la acción sin atajo (`Deshacer`).
- No hay etiquetas de texto en la banda (no cabe a 1024). La herramienta activa
  y la selección se verbalizan en la barra de estado.

### 3.2 Orden, nombre accesible, atajo y deshabilitado

| # | Grupo | Icono (20 px) | Nombre accesible | Atajo | Habilitado cuando |
|---:|---|---|---|---|---|
| 1 | Dibujo | Cursor | «Seleccionar» | `V` | Motor listo y al menos una capa visible |
| 2 | Dibujo | Punto con halo | «Punto» | `P` | Capa activa `point` visible y desbloqueada |
| 3 | Dibujo | Polilínea | «Línea» | `L` | Capa activa `path` visible y desbloqueada |
| 4 | Dibujo | Polígono | «Polígono» | `G` | Capa activa `region` visible y desbloqueada |
| 5 | Dibujo | Cuadrado | «Rectángulo» | `R` | Capa activa `region` visible y desbloqueada |
| 6 | Dibujo | Círculo | «Círculo» | `C` | Capa activa `region` visible y desbloqueada |
| 7 | Historial | Flecha curvar atrás | «Deshacer» | `Ctrl+Z` | Hay historial o un borrador activo |
| 8 | Historial | Flecha curvar delante | «Rehacer» | `Ctrl+Shift+Z` / `Ctrl+Y` | Hay pasos rehacibles |
| 9 | Documento | Disquete | «Guardar ahora» | `Ctrl+S` | `dirty` o `error`; nunca en `saving`/`saved`/`conflict` |
| 10 | Documento | Flecha hacia abajo | «Exportar…» | — | Motor listo; no en lectura, carga ni operación en curso |
| 11 | Documento | Flecha hacia arriba | «Importar GeoJSON en la capa activa…» | — | Motor listo, no en lectura y la capa activa está visible y desbloqueada |
| 12 | Vista | Lupa − | «Alejar» | `-` (con foco en el lienzo) | Motor listo |
| 13 | Vista | Lupa + | «Acercar» | `+` (con foco en el lienzo) | Motor listo |
| 14 | Vista | Esquinas | «Encuadrar el mapa» | `0` (con foco en el lienzo) | Hay elementos visibles |
| 15 | Paneles | Panel lateral | «Paneles» | — | Siempre (mientras la página esté montada) |

Agrupación final: `[1–6] | [7–8] | [9–11] | [12–14] | [15]`, con un filete fino
entre «Guardar» y «Exportar» dentro del grupo de documento. Los grupos
son `role="group"` con `aria-label` («Herramientas de dibujo», «Historial»,
«Archivo del mapa», «Vista del mapa»). **No se usa `role="toolbar"` con roving
tabindex**: 15 mandos con un solo tab stop y flechas consumidas complican el
teclado y chocan con los atajos de letra; el patrón `role="group"` ya existe en
el visor (#153, zoom) y mantiene un orden de tabulación predecible.

- Las seis herramientas son conmutadores excluyentes: `aria-pressed` en cada
  una, exactamente una `true` cuando hay capa compatible. Si no hay capa activa
  o es incompatible, todas las de dibujo quedan deshabilitadas y «Seleccionar»
  sigue disponible si hay algo visible.
- **Cambio de capa activa incompatible**: si la herramienta activa no pertenece
  a la familia de la nueva capa, se pasa a «Seleccionar» y se anuncia
  (`Seleccionar activa: «Caminos» es una capa de líneas.`). No se deja un estado
  imposible.
- Los botones deshabilitados no reciben foco. Su explicación vive en el aviso
  visible de la capa activa (§5.3) o en la placa del lienzo.

### 3.3 Atajos (contrato completo)

| Contexto | Tecla | Acción |
|---|---|---|
| Editor (foco fuera de campos de texto y sin diálogo abierto) | `V` `P` `L` `G` `R` `C` | Cambia de herramienta si está disponible |
| Editor | `Ctrl+Z` | Cancela el borrador si existe; si no, deshace |
| Editor | `Ctrl+Shift+Z` / `Ctrl+Y` | Rehace (cancela el borrador si existe) |
| Editor | `Ctrl+S` | Guarda si `dirty`/`error`; en `conflict` abre el banner/aviso |
| Editor | `Supr` | Borra la feature seleccionada si su capa no está bloqueada |
| Editor | `Esc` | Cancela el dibujo/edición de vértices; si no, deselecciona; si no, nada |
| Lienzo con foco | `+` / `-` | Zoom |
| Lienzo con foco | `0` | Encuadrar |
| Lienzo con foco | Flechas | Paneo |
| Lienzo con foco | `Intro` | Termina el dibujo si es válido |
| Fila de capa con foco | `Alt+↑` / `Alt+↓` | Sube/baja la capa |
| Diálogos | `Esc` | Cierra si no hay operación en curso |

Reglas:

- Los atajos se ignoran si el foco está en `input`, `textarea`, `select`,
  `[contenteditable]` o dentro de un `[role="dialog"]` (salvo los propios del
  diálogo). `Ctrl+S` dentro de un diálogo de texto guarda el formulario, no el
  mapa.
- `Ctrl+Z`/`Ctrl+Y` con una herramienta de dibujo activa también cancelan el
  borrador antes de tocar el historial.
- `Supr` nunca borra una feature de una capa bloqueada: se anuncia
  «La capa «X» está bloqueada.» sin cambiar nada.
- `Esc` no navega ni cierra la página.
- Los atajos no chocan con los del sistema ni con `Ctrl+K` (paleta). La paleta
  no se abre con una letra suelta.

---

## 4. Lienzo

### 4.1 Comportamiento por herramienta

| Herramienta | Clic izquierdo | Arrastrar izquierdo | Botón derecho / medio / `Espacio` | Rueda | Cursor |
|---|---|---|---|---|---|
| Seleccionar | Selecciona la feature bajo el puntero (±6 px) | Mueve la feature bajo el puntero (un paso al soltar) y la selecciona; en vacío, panea | Panea | Zoom | `default` / `grab` / `grabbing` |
| Punto | Añade un punto y mantiene la herramienta Punto para dibujar varios seguidos | Panea | Panea | Zoom | `crosshair` |
| Línea | Añade vértice | Panea | Panea | Zoom | `crosshair` |
| Polígono | Añade vértice | Panea | Panea | Zoom | `crosshair` |
| Rectángulo | — | Define el rectángulo de esquina a esquina; al soltar se confirma | Panea | Zoom | `crosshair` |
| Círculo | — | Define el círculo desde el centro al radio; al soltar se confirma | Panea | Zoom | `crosshair` |

- **Decisión**: con punto, línea y polígono, el arrastre izquierdo **panea** y el
  clic añade vértice. Así se puede colocar un vértice, arrastrar el mapa y
  seguir, sin cambiar de herramienta. Rectángulo y círculo usan el arrastre
  izquierdo para definirse; para mover el mapa mientras se dibujan, se usa el
  botón derecho/medio o `Espacio` + arrastre. El menú contextual del navegador se
  suprime sobre el lienzo (no hay menú contextual en esta issue).
- Mantener pulsada `Espacio` + arrastre izquierdo panea temporalmente en
  cualquier herramienta (equivalente de teclado y ratón). Al soltar, se vuelve a
  la herramienta.
- **Doble clic** o `Intro` termina línea/polígono si hay vértices suficientes;
  `Esc` cancela el borrador completo. No hay atajo para quitar el último vértice:
  Terra Draw 1 no expone una API pública fiable y no se anuncia una acción que no
  funciona.
- **Cambiar de herramienta o de capa con un borrador activo**: si el borrador
  es válido, se **confirma** (un paso de historial) y se anuncia «Dibujo
  terminado.»; si está incompleto, se **cancela** y se anuncia «Dibujo
  cancelado.». La misma regla se aplica antes de ocultar, bloquear, renombrar o
  eliminar la capa activa y antes de abrir un diálogo. Nunca queda un borrador
  huérfano ni se pierde en silencio una forma válida.
- El rectángulo y el círculo se confirman al soltar el arrastre (no requieren
  doble clic) y se normalizan a `Polygon` cerrado; un polígono degenerado se
  rechaza y se anuncia.
- Zoom y paneo **no crean pasos de historial**. El encuadre se guarda en
  `bounds` con la misma política que #153 (al salir o al guardar; no en cada
  gesto) — el detalle es de `task-architect`/implementación, no cambia la UI.
- Sin rotación ni inclinación: `bearing`/`pitch` siempre 0; `Shift+flechas` no
  rota.

### 4.2 Selección y edición de vértices

- **Selección**: contorno doble, halo exterior de 3 px `--surface-raised` y línea
  interior de 1,5 px `--focus`, para garantizar 3:1 sobre cualquier relleno de
  capa. Un clic en vacío con «Seleccionar» deselecciona (anuncio «Ningún elemento
  seleccionado.») y no crea paso de historial. La feature seleccionada se excluye
  de la fuente MapLibre y se carga en Terra Draw para editar vértices (ADR 0034,
  decisión 4).
- **Vértices**: asas de 9×9 px, relleno `--surface-raised`, borde 1,5 px
  `--focus`, radio 1 px; al hover/press crecen a 11 px. Sin asa si la capa está
  bloqueada.
- **Capa bloqueada**: la feature se puede seleccionar y consultar; el contorno
  usa línea discontinua (`stroke-dasharray: 4 3`) en `--focus` y no muestra
  asas. El panel de propiedades muestra el aviso de solo lectura. El estado no
  se comunica solo por el trazo: el aviso y la insignia «Bloqueada» lo dicen con
  texto.
- **Capa oculta**: no se pinta ni se puede seleccionar; no hay selección
  invisible.
- **Mover**: arrastrar una feature seleccionada con «Seleccionar» la desplaza;
  un solo paso de historial al soltar. Mientras se arrastra, el panel de
  propiedades actualiza las coordenadas solo si es punto (con `Intl`), sin
  anunciar cada píxel.
- **Duplicar** crea una copia con ID nuevo en la misma capa, la selecciona y la
  deja encima del original; se anuncia «Elemento duplicado. Arrástralo para
  separarlo.» (riesgo en §16). **Borrar** exige que la capa no esté
  bloqueada; si la feature está seleccionada y se borra, el foco vuelve al
  lienzo y se anuncia.
- Tolerancia de selección: 6 px de radio, orden determinista por capa superior y
  orden de feature (plan). El clic selecciona también la capa de la feature como
  capa activa (aunque esté bloqueada); si la capa estaba oculta no se pinta, así
  que no se puede clicar.

### 4.3 Placas (estados sobre el lienzo)

- Reutilizan el estilo de placa de #153, extraído a la clase compartida
  `.wc-map-plate`: `--surface-raised`, borde `--border`, radio `--radius-md`,
  centrada, máximo `min(28rem, 100% − 32px)`, texto `--fg`. **Ningún texto se
  pinta directamente sobre el mapa.**
- Placas posibles:
  - Cargando: «Preparando el editor…» (`role="status"`).
  - Vacío (capas pero 0 features): título + descripción + **una** primaria
    «Empezar a dibujar» (activa la primera herramienta compatible con el tipo de
    la capa activa —punto, línea o polígono— y enfoca el lienzo).
  - Sin capas: título + descripción + **una** primaria «Crear capa».
  - Todas ocultas: título + descripción + «Mostrar todas las capas».
  - Capa activa oculta/bloqueada **no** usa placa (el mapa sigue visible): usa el
    aviso de la barra de estado y la explicación de Propiedades (§5.3).
- Un `aria-busy` en el `section` de la etapa mientras el motor no está listo.

### 4.4 Foco del lienzo

- Tras `load`, el contenedor de MapLibre recibe `role="application"`,
  `aria-label="Editor del mapa «X»"`, `aria-describedby="wc-map-editor-help"`,
  `tabIndex=0` y `aria-keyshortcuts="V P L G R C Control+Z Control+Shift+Z Control+Y Control+S Delete Escape Enter"`.
- Un **único** tab stop para el lienzo. El anillo de foco se pinta en el marco
  (`:has(canvas:focus-visible)` con respaldo `:focus-within`) porque el marco
  tiene 2 px de `--surface-raised` y el anillo nunca queda sobre color
  arbitrario.
- La ayuda visible cubre el manejo básico (flechas, `+`/`-`, `0`, `Esc` y
  «funciona sin conexión»). El botón **«Atajos»** abre un diálogo compacto con
  la tabla completa (§11, `editor.shortcuts`); es la vía recomendada para no
  alargar la ayuda. Si se omite el diálogo, la ayuda debe listar todos los
  atajos y puede ocupar hasta tres líneas.

---

## 5. Panel derecho

### 5.1 Composición

- `aside` sobre `--surface`, radio `--radius-md`, relleno `--space-3`,
  `display:flex; flex-direction:column; min-height:0`.
- Dos secciones apiladas:
  1. **Capas** (siempre visible; `flex: 1 1 auto`, mínimo 12 rem).
  2. **Propiedades** (`DisclosureSection`, `flex: 0 1 auto`, máximo
     `min(20rem, 32 %)` de la altura; **abierta por defecto** y se recuerda su
     estado en la sesión. Al seleccionar una feature se abre si estaba cerrada;
     no se cierra sola al deseleccionar).
- Cada sección tiene su propio scroll (`overflow-y:auto`) con `scroll-padding`
  para que el anillo de foco no se recorte. La cabecera de cada sección queda
  fuera del scroll.
- A 240 px, el panel usa una sola columna; no hay tarjetas anidadas ni bordes
  decorativos, solo filetes `--border` entre secciones.

### 5.2 Capas

**Cabecera**

- `h3` «Capas» (serif 16 px) + resumen «N de M capas visibles» (mono 13 px,
  `--muted`).
- **«Nueva capa»**: `Button secondary size="sm"` a la derecha de la cabecera,
  con icono «+» (16 px). Deshabilitado con 64 capas; el hint visible bajo el
  botón explica el límite (`messages.maps.editor.layers.limit`).
- Nota fija: «Arriba se pinta encima. Ocultas: no se dibujan ni seleccionan.
  Bloqueadas: se ven, no se editan.» (máximo 3 líneas a 240 px, `--muted`,
  `--text-sm`; se conserva completa, sin truncar ni `line-clamp`).

**Orden de la lista**

- Se muestra **de arriba abajo según el orden de pintado inverso**: la primera
  fila es la capa que queda encima. El documento sigue con su orden de array
  (índice 0 = fondo); la UI invierte solo la presentación. «Subir» acerca al
  frente; «Bajar» aleja. Esto se documenta en la nota y en el manual, y no
  cambia el modelo (decisión D-154-05).
- **Capa activa inicial**: la primera capa visible y desbloqueada en orden de
  frente a fondo; si no hay ninguna, la primera visible; si no hay capas, no hay
  capa activa. Es estado de sesión, no se persiste en el documento; al recargar
  el mapa se vuelve a resolver con la misma regla.

**Fila de capa** (`li.wc-map-editor__layer[data-layer-id][data-active][data-visible][data-locked]`)

```text
li.wc-map-editor__layer
├─ div.wc-map-editor__layer-row
│  ├─ IconButton sm  «Ocultar la capa «X»» / «Mostrar la capa «X»»   (ojo)
│  ├─ button.wc-map-editor__layer-select  aria-pressed  aria-describedby
│  │     (nombre accesible «Capa «X»»; el texto visible es el nombre)
│  │  ├─ span.wc-map-editor__swatch       (10×10, decorativo)
│  │  └─ span.wc-map-editor__layer-name   (nombre, sin truncar)
│  └─ Menu ⋯ «Acciones de la capa «X»»
└─ div.wc-map-editor__layer-meta
   ├─ IconButton sm «Bloquear la capa «X»» / «Desbloquear…»          (candado)
   └─ p  «Regiones · 12 elementos · Activa · Oculta · Bloqueada»
```

- La fila seleccionada (capa activa) lleva `--accent-surface`, filete izquierdo
  de 2 px `--accent`, texto `--fg` y la palabra **«Activa»** en la meta (no solo
  color). El resto de filas: fondo transparente; hover `--surface-raised`.
- Capa oculta: nombre en `--muted`, meta con «Oculta» y **borde izquierdo
  discontinuo**; el estado lo comunica el botón de ojo (icono propio + nombre
  dinámico) y la palabra «Oculta». No se añade opacidad al texto por debajo de
  AA.
- Capa bloqueada: icono de candado cerrado en `--warning` + «Bloqueada» en la
  meta; el botón de ojo sigue disponible. El icono no es el único indicador: la
  palabra «Bloqueada» y el aviso de propiedades lo explican.
- Muestra de color: 10×10, `outline:1px solid var(--border-strong)`; es una
  marca, nunca el único indicador. Se extrae la clase compartida
  `.wc-map-swatch` desde `.wc-map-layers__swatch` para no duplicar reglas.
- Nombre de capa: `overflow-wrap:anywhere`; la fila crece en alto y la lista
  desplaza. **No se trunca con ellipsis** (contenido esencial).
- La meta es mono 12 px, `--muted`, separada por `·` con CSS. Recuento con
  plurales ICU. Con 240 px puede ocupar dos líneas; se permite.

**Acciones por capa**

| Acción | Dónde | Confirmación | Historial |
|---|---|---|---|
| Hacer activa | Botón de la fila | Inmediata | No (estado de sesión) |
| Mostrar/ocultar | Botón de ojo | Inmediata | **Sí**, un paso |
| Bloquear/desbloquear | Botón de candado | Inmediata | **Sí**, un paso |
| Subir / Bajar | Menú `⋯`, ítems con nombre de capa | Inmediata | **Sí**, un paso por movimiento |
| Renombrar | Menú `⋯` → diálogo | Diálogo con `TextField` | **Sí**, un paso al guardar |
| Eliminar | Menú `⋯` (danger, separado) | Diálogo si tiene elementos; directo si está vacía | **Sí**, un paso |

- Las acciones de capa siguen disponibles durante un borrador: primero se
  confirma (si es válido) o cancela (si no), según §4.1, y después se aplica la
  acción. No hay estados a medias.
- Renombrar: diálogo 36 rem, título «Renombrar la capa», campo «Nombre de la
  capa» (1–120, obligatorio, `autoFocusOnOpen`, selección completa), ayuda
  «Hasta 120 caracteres.», acciones Cancelar / «Guardar nombre». Éxito: toast
  «Capa renombrada.» y foco al botón de la fila.
- Eliminar con elementos: título «Eliminar «X»», cuerpo «Se eliminará la capa
  junto con 12 elementos. Puedes deshacerlo con Ctrl+Z mientras esta ventana
  siga abierta.», primaria danger «Eliminar capa», foco inicial en Cancelar. Sin
  elementos: se elimina sin diálogo y se anuncia «Capa «X» eliminada.».
- Al eliminar: la capa activa pasa a la siguiente visible y desbloqueada; si no
  hay, a la primera de la lista; si no hay capas, la placa «Sin capas» toma el
  foco. Se anuncia.
- Al crear: diálogo 36 rem, título «Crear capa», lead «Las capas agrupan
  elementos del mismo tipo. El tipo no se puede cambiar después.», campo Nombre,
  `RadioGroup` «Tipo de capa» con tres opciones:
  - «Regiones (polígonos, rectángulos y círculos)»
  - «Caminos (líneas)»
  - «Lugares (puntos)»

  Acciones Cancelar / «Crear capa». La capa nueva se crea al frente, se activa,
  se anuncia y el foco pasa a su botón. `maxLength=120`, error de campo si está
  vacía, error de formulario genérico. Los nombres de capa pueden repetirse como
  en el documento; no se inventa una restricción.

### 5.3 Capa activa oculta o bloqueada

- El aviso **canónico vive en la barra de estado** (siempre visible, aunque el
  panel esté plegado) y es el `aria-describedby` de las herramientas de dibujo
  deshabilitadas:
  - Oculta: «La capa activa «X» está oculta. Hazla visible para dibujar.» +
    botón **«Mostrar capa»**.
  - Bloqueada: «La capa activa «X» está bloqueada. Desbloquéala para editar.» +
    botón **«Desbloquear capa»**.
  - Fondo `--warning-surface`, borde 1 px `--warning`, texto `--fg`, icono
    decorativo. **No es una región viva**: el cambio se anuncia una sola vez por
    el anunciador global (§6.2), sin duplicar el mensaje.
  - Ocupa el lugar de la herramienta/borrador en la barra; el guardado sigue a
    la derecha.
- La sección de propiedades repite la explicación completa en texto estático
  (sin `role="status"`, para no duplicar el anuncio):
  - Oculta: «La capa activa «X» está oculta. Hazla visible para dibujar o
    seleccionar sus elementos.» + «Mostrar capa».
  - Bloqueada: «La capa activa «X» está bloqueada. Desbloquéala para dibujar o
    editar elementos.» + «Desbloquear capa».
- Mientras el estado persista, las herramientas de dibujo de esa capa quedan
  deshabilitadas; «Seleccionar» sigue disponible si hay capas visibles.

### 5.4 Propiedades de la feature seleccionada

**Sin selección**

- Título «Propiedades» (plegable).
- Resumen de la capa activa: nombre, tipo y recuento («Capa activa: Caminos ·
  líneas · 12 elementos»).
- Vacío: «Ningún elemento seleccionado» + «Con la herramienta Seleccionar (V),
  haz clic en un elemento del mapa para ver sus datos.»
- **Estilo de la capa activa** en esta sección (visible cuando la sección está
  abierta, que lo está por defecto), en una subsección «Estilo de la capa»
  (§5.5).

**Con selección** (`section[data-feature-id]`)

```text
section.wc-map-editor__properties
├─ header: h3 «Propiedades» + Badge «Bloqueada» (si aplica)
├─ p «Elemento seleccionado»
├─ dl.wc-map-editor__facts        (dos columnas, mono los valores)
│  ├─ Tipo: Punto | Línea | Polígono
│  ├─ Capa: «X»
│  ├─ Vértices: N
│  └─ Coordenadas: Longitud / Latitud   (solo Point)
└─ div.wc-map-editor__property-actions
   ├─ Button secondary «Duplicar»
   ├─ Button ghost danger «Borrar elemento»
   └─ Button ghost «Deseleccionar»
```

- Tipo: se muestra la **geometría guardada**; un rectángulo o círculo aparece
  como «Polígono» (no se promete recordar la herramienta).
- Vértices: número con `Intl`; un punto cuenta 1.
- Coordenadas: si es `Point`, dos filas «Longitud» y «Latitud» con 6 decimales
  (`Intl.NumberFormat`, separador del locale) en mono, `title` con el valor
  completo de 7 decimales; ayuda «Longitud y latitud.». **No editables** en esta
  issue.
- Capa bloqueada: se añade un aviso de solo lectura «La capa de este elemento
  está bloqueada. Puedes consultar sus datos, pero no editarlo.» + acción
  «Desbloquear la capa». «Duplicar» y «Borrar elemento» quedan deshabilitados
  (no enfocables) y el aviso es la explicación.
- Acciones: «Duplicar» (secundaria) y «Borrar elemento» (fantasma danger). Borrar
  desde el panel no exige diálogo si se puede deshacer (hay historial); se
  anuncia y el foco vuelve al lienzo. Si la selección es de una capa bloqueada,
  las acciones están deshabilitadas (arriba).
- Al seleccionar, **no se mueve el foco**; se anuncia «Elemento seleccionado:
  Polígono en «X». 5 vértices.» (`polite`).
- «Deseleccionar» deja el foco en el lienzo.

### 5.5 Estilo por capa (roles cerrados)

Subsección «Estilo de la capa» dentro de Propiedades, con la capa activa como
sujeto. Cuatro controles como máximo:

| Control | Componente | Rango/valores | Se aplica a |
|---|---|---|---|
| Relleno | `SelectField` | «Automático», «Musgo», «Ocre», «Pizarra», «Peligro» | `region`, `point` |
| Borde | `SelectField` | mismos valores | `region`, `path`, `point` |
| Grosor | `input[type=range]` 0,5–8, paso 0,5 | valor visible «1,5 px» | `region`, `path`, `point` |
| Opacidad | `input[type=range]` 10–100 %, paso 5 | valor visible «35 %» | todas |

- «Automático» = `null` en la capa: hereda el estilo de su familia (y, si la
  familia también es `null`, el rol por defecto del tipo: `moss`/`ochre`/
  `prussian`). La ayuda indica «Heredado del tipo.» y el nombre del rol se
  muestra en texto; el color se comprueba en el mapa y en la muestra de la fila
  de capa. No hay «ninguno» ni hex.
- Los sliders son `<input type="range">` nativos con `accent-color: var(--accent)`,
  pista `--border`, valor visible en mono y `aria-valuetext` con la unidad
  («35 %», «1,5 px»). Foco visible con el anillo global.
- Con un valor heredado, los sliders de grosor y opacidad se muestran en el
  valor efectivo de la familia; al moverlos se fija un valor concreto en la capa
  (una sola entrada de historial, §5.5). El botón «Restablecer el estilo» vuelve
  los cuatro campos a `null`.
- Para `path`, «Relleno» se deshabilita con la ayuda «Los caminos no tienen
  relleno.» (visible, no tooltip).
- Para `point`, «Relleno» es el interior del marcador y «Borde» su anillo.
- Opacidad mínima 10 %: para ocultar una capa se usa el ojo. El documento admite
  0, pero la UI no lo ofrece (decisión D-154-06).

**Confirmación sin historial por píxel/tecla (obligatorio)**

| Interacción | Previsualización | Confirmación e historial |
|---|---|---|
| Elegir relleno/borde | Inmediata al elegir | Un paso discreto por cambio |
| Arrastrar opacidad/grosor | En vivo con un estilo borrador (no toca el documento) | Al soltar (`pointerup`), al salir del control (`blur`) o al terminar una pulsación de flecha; **una sola entrada** por ráfaga |
| Flechas en el slider | En vivo | Se agrupan cambios consecutivos del mismo control dentro de 600 ms en un único paso |
| `Esc` durante el arrastre | — | Revierte al valor anterior al foco y no crea paso |
| Visibilidad/bloqueo | Inmediata | Un paso por cambio |
| Renombrar/crear/eliminar capa | Diálogo | Un paso al confirmar |
| Subir/bajar capa | Inmediata | Un paso por movimiento; `Alt+↑/↓` repetido se agrupa en 600 ms |
| Dibujar/mover/vértices | Borrador fuera del documento | Un paso al confirmar (o al soltar) |
| Duplicar/borrar feature | Inmediata | Un paso |
| Importar | — | **Un solo paso** para todo el lote |
| Exportar, pan, zoom, encuadrar | — | Sin paso |

- El agrupado se implementa con una clave de coalescencia
  `(layerId, property)` y una ventana de 600 ms; el primer cambio de la ráfaga
  crea el paso y los siguientes lo actualizan, no añaden.
- Mientras hay un estilo borrador sin confirmar, el panel no se considera
  «guardado»: la barra de estado mantiene el estado real del documento.

---

## 6. Barra de estado y autoguardado

### 6.1 Contenido

```text
div.wc-map-editor__statusbar
├─ p.wc-map-editor__tool-state
│  «Herramienta: Línea» · «Borrador: 3 vértices» · «1 elemento seleccionado»
├─ div.wc-map-editor__layer-notice#wc-map-layer-notice   (solo capa oculta/bloqueada)
│  texto + Button sm «Mostrar capa» | «Desbloquear capa»
└─ div.wc-map-editor__save[role=group aria-label="Guardado"]
   ├─ span.wc-map-editor__save-text[data-save-state]
   ├─ time.wc-map-editor__save-time      («hace 12 s»)
   └─ Button sm «Reintentar» | «Resolver conflicto»   (según estado)
```

- El aviso de capa sustituye al bloque de herramienta/borrador mientras exista;
  la selección y el guardado siguen visibles.
- Mono 13 px. La izquierda en `--muted` con la parte activa en `--fg`; la
  derecha alineada al final (`margin-inline-start:auto`), con `flex-wrap`.
- La herramienta activa se escribe con su nombre («Seleccionar», «Punto»…). Si
  hay borrador: «Borrador · Línea · 3 vértices». Si hay selección: «1 elemento
  seleccionado» (plurales ICU). Los tres segmentos se separan con `·` por CSS.

### 6.2 Estados de guardado

| `data-save-state` | Texto visible | Hora | Color | Acción |
|---|---|---|---|---|
| `idle` | «Sin cambios» (solo al abrir) | — | `--muted` | — |
| `dirty` | «Cambios sin guardar» | — | `--warning` | «Guardar ahora» (banda) |
| `saving` | «Guardando…» | — | `--muted` | — |
| `saved` | «Guardado» | `<time>` «hace 12 s» | `--success` | — |
| `error` | «No se pudo guardar» + «Tus cambios siguen en esta ventana.» | — | `--danger` | «Reintentar» |
| `conflict` | «Conflicto sin resolver» | — | `--warning` | «Resolver conflicto» |

- La hora relativa usa `Intl.RelativeTimeFormat` (misma utilidad que Mundos) y se
  refresca cada 30 s o al recuperar el foco; `title` y `dateTime` con la hora
  completa.
- Reintentos automáticos: 3 (2/5/10 s). Mientras reintenta, el texto sigue
  «Guardando…» y una región viva anuncia «Nuevo intento de guardado» solo tras
  el primer fallo (no en cada intento). Tras el tercero, `error` y espera
  acción.
- `Ctrl+S` y «Guardar ahora» fuerzan un guardado si `dirty`/`error`.
- **Anuncios (una sola región viva, moderada):**
  - `polite`: «Cambios guardados.» al terminar un guardado **manual** o tras un
    error recuperado; en el autoguardado rutinario, como máximo **una vez cada
    30 s** para no repetir el mensaje en cada ráfaga. También «Capa «X» oculta.»;
    «Capa «X» bloqueada.»; «Capa «X» creada/eliminada.»; «Elemento duplicado…»;
    «Elemento borrado.»; «Cambio deshecho.»
  - `assertive`: el conflicto y el error de guardado definitivo.
  - `saving` no se anuncia: el indicador visible basta y evita el ruido de
    estados transitorios.
- Ningún mensaje se duplica en dos regiones vivas ni en toast + live.

### 6.3 Conflicto (nunca sobrescribir)

- Banner **no modal** entre la banda y el cuerpo, `role="alert"`,
  `aria-labelledby`/`aria-describedby`, fondo `--warning-surface`, borde 1 px
  `--warning`, filete izquierdo de 3 px `--warning`, texto `--fg`, icono
  decorativo.
- Texto: título «El mapa cambió en otra ventana» y descripción «Otra ventana
  guardó una versión más reciente de este mapa. No se ha sobrescrito nada: elige
  cómo continuar.»
- Acciones (en este orden): **«Recargar el mapa»** (secundaria), **«Guardar como
  copia»** (secundaria), **«Seguir editando»** (fantasma).
- «Recargar el mapa» abre un diálogo de confirmación (se descartan los cambios
  locales): título «Recargar el mapa», cuerpo «Se descartarán los cambios sin
  guardar de esta ventana y se cargará la versión más reciente guardada.»,
  acciones «Seguir editando» (foco inicial) / «Descartar y recargar» (danger,
  `dismissible={false}` mientras recarga). Tras recargar: historial reiniciado,
  estado `saved`, encuadre restaurado, foco al lienzo.
- «Guardar como copia» abre un diálogo con nombre propuesto «X (copia local)»
  (editable, 1–120), lead que explica que la copia es independiente y que el
  original conserva la versión más reciente; primaria «Guardar copia». Al
  terminar, se navega a la copia (`onOpenMap`) y se avisa con toast.
- «Seguir editando» oculta el banner, pero el estado sigue `conflict` y la barra
  muestra «Conflicto sin resolver» + «Resolver conflicto» para reabrirlo. La
  banda «Guardar» queda deshabilitada. **No se guarda ni se pisa el documento.**
- Con el banner visible a 1024×700, el lienzo baja a ~294 px (por encima del
  mínimo 288). Si el nombre del mapa ocupa tres líneas, la página desplaza en
  vertical; nunca en horizontal.

### 6.4 Salida con cambios

- «Volver a los mapas» con `dirty`, `saving`, `error` o `conflict` abre un
  diálogo de descarte:
  - Título «Cambios sin guardar».
  - Cuerpo «Este mapa tiene cambios que aún no se han guardado. Si sales ahora,
    se perderán.»
  - Acciones: «Seguir editando» (foco inicial, `data-autofocus`), **«Guardar y
    salir»** (primaria; solo si el estado permite guardar) y «Descartar cambios y
    salir» (danger). En `conflict`/`error` se omite «Guardar y salir» y el cuerpo
    añade el motivo («Hay un conflicto sin resolver.» / «El último guardado
    falló.»).
  - `dismissible={false}` mientras guarda; `Esc` = seguir editando.
- Con `saved`/`idle` se sale sin diálogo.
- Cerrar la ventana del sistema con cambios: mismo diálogo (o el equivalente del
  proceso principal); nunca se pierde contenido en silencio.

---

## 7. Exportar e importar

### 7.1 Diálogo de exportación

- `Dialog` de 36 rem, título «Exportar el mapa».
- Lead: «Se exportan solo las capas visibles y el encuadre actual.»
- **Formato** (`RadioGroup`, tres opciones con descripción debajo):
  - **GeoJSON** — «Datos vectoriales para otras herramientas. Incluye capas
    visibles, geometrías y propiedades; no guarda colores ni grosores.»
  - **SVG** — «Dibujo vectorial del encuadre actual. No incluye etiquetas; las
    etiquetas llegarán en una próxima versión.»
  - **PNG** — «Imagen del encuadre actual con al menos 1.920 px de ancho.»
- Nota estática (no un control): «Las capas ocultas no se exportan. Si no hay
  capas visibles, la exportación no está disponible.»
- Campo **«Nombre del archivo»** (1–120, obligatorio, `autoFocusOnOpen`),
  precargado con el nombre del mapa saneado (sin extensión y sin rutas); ayuda
  «La extensión se añade automáticamente.»; error «Escribe un nombre para el
  archivo.» / «El nombre no puede superar los 120 caracteres.».
- Acciones: Cancelar (fantasma) / **Exportar** (primaria). Mientras escribe:
  primaria `loading`, ambas deshabilitadas, `aria-busy`, `Escape` bloqueado.
- Éxito: cierra y toast «Mapa exportado como «X.geojson».» (usa el `fileName`
  devuelto por main; **nunca** una ruta). Cancelar el diálogo nativo no es un
  error: no se escribe nada, el diálogo de la aplicación **sigue abierto** y no
  se muestra ningún aviso.
- Errores legibles: «No se pudo exportar el mapa. Inténtalo de nuevo.»; «El
  archivo es demasiado grande para el formato elegido.»; «No se pudo escribir el
  archivo. Revisa el espacio libre del disco.». Sin rutas, sin códigos.
- Si no hay capas visibles, la primaria está deshabilitada y una nota visible lo
  explica; no se abre un diálogo nativo inútil.

### 7.2 Importación directa a la capa activa

- **Sin diálogo ni vista previa.** El botón de la banda
  **«Importar GeoJSON en la capa activa…»** abre directamente el selector nativo
  de archivos. Al elegir un archivo, el lote se valida y se aplica a la **capa
  activa** como **un único paso** de historial que se puede deshacer.
- **Disponibilidad.** El botón se deshabilita si el motor no está listo, si hay
  una lectura en curso, si no hay capa activa o si esa capa está **oculta o
  bloqueada**. La explicación no es un tooltip: el aviso de la capa activa
  (§5.3) y la ayuda visible indican cómo mostrarla o desbloquearla.
- **Aviso de importación directa.** La ayuda incluye «Importar GeoJSON añade los
  elementos a la capa activa, sin vista previa.». No se pide confirmación
  adicional ni se muestra un recuento previo.
- Límites del contrato (documentados en el manual y validados por main):
  **5 MiB** y **2.000 elementos** por archivo; el mapa no puede superar
  **2.000 elementos** ni **8 MiB**.
- Al pulsar, el renderer envía `maps:importGeoJson({ layerId })`; el proceso
  principal abre el diálogo nativo, comprueba el tamaño con `stat`, parsea el
  lote con `parseMapGeoJson` y devuelve `{ status, fileName, features }` o un
  código de error. Cancelar el diálogo nativo no es un error y no cambia nada.
- Validaciones después de leer (además de las de main):
  - Compatibilidad de geometrías con el tipo de la capa activa:
    `Point`→Lugares, `LineString`→Caminos, `Polygon`→Regiones. Si no coincide:
    «El archivo no encaja con el tipo de la capa elegida.».
  - Mezcla de tipos en un archivo: «El archivo mezcla puntos, líneas y
    polígonos. Impórtalo por tipos en capas distintas.».
  - Límite del documento: «La importación superaría el límite de 2.000 elementos
    del mapa. No se ha importado nada.» / «…8 MiB…».
  - Capa eliminada o bloqueada entre la apertura y la aplicación: «La capa de
    destino ya no está disponible. Elige otra.».
- Éxito: aplica el lote como un solo paso, **selecciona el primer elemento
  importado** (panel de propiedades), actualiza el recuento de la capa y muestra
  el aviso «Se han importado N elementos en «Y».»; no se abre ningún diálogo.
- **Errores legibles por código** (nunca el mensaje crudo ni la ruta), en un
  aviso de la aplicación:

| Código | Texto |
|---|---|
| JSON inválido | «El archivo no es un GeoJSON válido. Comprueba que sea un archivo .geojson.» |
| Demasiado grande | «El archivo supera los 5 MiB. Reduce su tamaño e inténtalo de nuevo.» |
| Demasiados elementos | «El archivo supera los 2.000 elementos. Divídelo en varios archivos.» |
| Geometrías múltiples o colección | «El archivo contiene geometrías múltiples o una colección de geometrías. Esta versión solo admite una geometría simple por elemento; sepáralas en elementos individuales.» |
| Agujeros | «El archivo contiene polígonos con agujeros. Esta versión no los admite.» |
| Geometría no admitida | «Solo se admiten puntos, líneas y polígonos.» |
| Archivo vacío | «El archivo no contiene elementos que se puedan importar.» |
| Error desconocido | «No se pudo importar el archivo. Inténtalo de nuevo.» |

- `MultiPoint`, `MultiLineString`, `MultiPolygon` y `GeometryCollection`
  comparten el código `MAP_GEOJSON_MULTI_GEOMETRY` y su mensaje propio; no se
  confunden con una geometría no admitida (`MAP_GEOJSON_UNSUPPORTED_GEOMETRY`).

### 7.3 Estados de operación

- Exportar/Importar deshabilitados en la banda mientras hay una operación en
  curso (los diálogos son modales, pero el estado del documento también lo
  refleja).
- Ninguna operación de archivo bloquea el autoguardado del documento; ambas
  pueden convivir (el guardado sigue su curso).

---

## 8. Estados de pantalla

### 8.1 Matriz

| Estado | `data-editor-status` | Composición | Acciones |
|---|---|---|---|
| Cargando | `loading` | Barra con nombre de respaldo; `aria-busy` en la etapa; placa «Preparando el editor…»; banda y panel con esqueletos `aria-hidden` | — |
| Listo | `ready` | Lienzo + banda + panel; `data-map-ready="true"` | Todas |
| Vacío (0 elementos) | `empty` | Placa de vacío + primaria «Empezar a dibujar»; panel con capas y estilo | Dibujar |
| Sin capas | `empty` | Placa «Este mapa no tiene capas» + «Crear capa»; panel con vacío + «Nueva capa» | Crear capa |
| Todas ocultas | `ready` | Placa «Todas las capas están ocultas» + «Mostrar todas las capas» | Mostrar todas |
| Capa activa oculta | `ready` | Aviso con acción en la barra de estado + explicación en Propiedades; herramientas de dibujo deshabilitadas | «Mostrar capa» |
| Capa activa bloqueada | `ready` | Aviso con acción en la barra de estado + explicación en Propiedades; herramientas de dibujo deshabilitadas; selección en lectura | «Desbloquear capa» |
| Sin selección | `ready` | Propiedades en vacío + estilo de la capa | Seleccionar |
| Selección | `ready` | Datos de la feature + acciones | Duplicar / Borrar |
| Dibujando | `ready` | Barra «Borrador · N vértices»; ayuda de dibujo; `data-selection="drawing"` | Intro / Esc |
| Guardando | `ready` | `data-save-state="saving"`; banda «Guardar» deshabilitado | — |
| Guardado | `ready` | `data-save-state="saved"` + hora relativa | — |
| Error de guardado | `ready` | Estado `error` + «Reintentar» en la barra | Reintentar |
| Conflicto | `ready` | Banner no modal + `data-save-state="conflict"` | Recargar / Copia / Seguir |
| Exportando | `ready` | Diálogo modal `aria-busy`, primaria `loading` | — |
| Importando | `ready` | `data-import-status="importing"`; botón deshabilitado y aviso de progreso; sin diálogo | — |
| Error de motor | `engine` | Alerta «No se pudo iniciar el editor» + reintentar / volver | Reintentar |
| WebGL ausente | `webgl` | Alerta «Este equipo no puede iniciar el editor» + volver a comprobar / volver | Reintentar |
| Documento inválido o versión posterior (v3+) | `invalid` | `data-editor-mode="invalid"`; alerta «El mapa no se puede abrir»; el editor no se monta y no hay vista de consulta; no se modifica nada | Volver |
| Mapa inexistente | `not-found` | Alerta «Este mapa ya no existe» | Volver |
| Chunk fallido | `error` | Alerta «No se pudo cargar el editor» + reintentar (recarga) / volver | Reintentar |

- Ningún estado pinta `error.message`, una ruta ni JSON crudo.
- Si el motor falla después de cargar, el documento y el historial siguen en
  memoria: «Reintentar» reconstruye el lienzo con el estado actual y no se pierde
  nada. Solo se sale de la pantalla con el diálogo de descarte si hay cambios sin
  guardar.
- Las alertas de pantalla completa reutilizan `.wc-alert` (borde `--danger`,
  fondo `--danger-surface`, texto `--fg`).
- **Modo seguro**: si el contrato lo expone, `SAFE_MODE` con copy «Los mapas no
  están disponibles en modo seguro»; si no, error genérico. No se inventa un
  banner global.

### 8.2 Carga y esqueletos

- Cabecera con el nombre real si ya se conoce; si no, el respaldo «Mapa».
- Banda con todos los mandos deshabilitados salvo «Paneles» (no esqueletos: el
  layout no salta) y el panel con 3 filas esqueleto y una sección de propiedades
  esqueleto; todo `aria-hidden`, contenedor `aria-busy`.
- Sin pulso con `prefers-reduced-motion`.

### 8.3 Documento inválido o versión posterior

- `parseMapDocument`/`parseMapDocumentJson` rechazan una versión **3 o superior**
  con `MAP_DOCUMENT_UNSUPPORTED_VERSION`. La pantalla cae en
  `data-editor-status="invalid"` y `data-editor-mode="invalid"`.
- Se muestra una alerta de pantalla completa con `canvas.invalidTitle` («El mapa
  no se puede abrir») y `canvas.invalidDescription`, que menciona el documento
  inválido o guardado con una versión más reciente. La única acción es **Volver a
  los mapas**.
- **No hay vista de consulta en #154**: el editor no se monta, no se carga
  MapLibre ni Terra Draw y no se puede abrir ni exportar el mapa. Los datos
  guardados **no se modifican**.
- La vista de consulta para versiones posteriores queda **fuera de alcance** y
  exigiría una issue propia.

---

## 9. Temas y tokens

### 9.1 Roles por superficie (sin tokens globales nuevos)

| Superficie / elemento | Token |
|---|---|
| Página y cabecera | `--bg`; texto `--fg`; meta `--muted` |
| Banda de instrumentos | `--surface`; filetes y separadores `--border` |
| Herramienta activa | `--selection` + `--fg`; filete inferior `--accent` |
| Hover de mandos | `--surface-raised` |
| Mandos deshabilitados | icono `--disabled-text` (sin fondo) |
| Marco del lienzo | `--surface-raised` (2 px) + borde `--border-strong` |
| Lienzo | `--surface-sunken` |
| Placas | `--surface-raised`, borde `--border`, texto `--fg` |
| Panel | `--surface`; filetes `--border` |
| Capa activa | `--accent-surface`, filete izquierdo `--accent`, texto `--fg`, palabra «Activa» |
| Fila de capa en hover | `--surface-raised` |
| Muestra de color | `--entity-*` + `outline:1px solid var(--border-strong)` |
| Aviso de capa | `--warning-surface`, borde `--warning`, texto `--fg` |
| Banner de conflicto | `--warning-surface`, borde y filete `--warning`, texto `--fg` |
| Guardado: `saved` / `dirty` / `saving` / `error` | `--success` / `--warning` / `--muted` / `--danger` |
| Botón «Reintentar» | `--danger` sobre `--surface` (botón fantasma con texto) |
| Selección en el mapa | halo `--surface-raised` + `--focus` |
| Diálogos | `--surface-raised`, velo `--overlay` |
| Foco | `--focus` (2 px + 2 px) |

### 9.2 Capa local de alias

Dentro de `.wc-map-editor`, sin tocar `palette.css`, `semantic.css` ni
`maps.css` del visor:

```css
.wc-map-editor {
  --wc-map-bg: var(--surface-sunken);
  --wc-map-frame: var(--border-strong);
  --wc-map-selection: var(--focus);
  --wc-map-selection-halo: var(--surface-raised);
  --wc-map-active-layer: var(--accent-surface);
  --wc-map-active-rule: var(--accent);
}
```

- Sin overrides `[data-theme]`: los roles ya se resuelven por tema. Si algún
  ajuste exigiera un override, se agrupa `[data-theme='light']` /
  `[data-theme='dark']` con una sola fuente de verdad por regla.
- **No hay colores hardcodeados.** El halo de selección (`--surface-raised`) es
  un rol, no un blanco literal.
- Los colores de capa siguen siendo la lista cerrada `moss`, `ochre`,
  `prussian`, `danger` → `--entity-*`. Ningún hex.

### 9.3 Contraste AA (parejas nuevas para §4.5 y `design-tokens.test.ts`)

| Pareja | Claro | Oscuro | Mínimo |
|---|---:|---:|---:|
| `--success` sobre `--bg` (guardado) | 5,73:1 | 10,37:1 | 4,5:1 |
| `--warning` sobre `--bg` (sin guardar) | 5,37:1 | 9,80:1 | 4,5:1 |
| `--danger` sobre `--bg` (error) | 6,07:1 | 8,93:1 | 4,5:1 |
| `--fg` sobre `--selection` (herramienta activa) | 11,44:1 | 11,22:1 | 4,5:1 |
| `--fg` sobre `--accent-surface` (capa activa) | 12,77:1 | 11,17:1 | 4,5:1 |
| `--accent` sobre `--accent-surface` (filete) | 6,54:1 | 5,44:1 | 3:1 |
| `--disabled-text` sobre `--surface` (mandos) | 5,34:1 | 7,15:1 | 4,5:1 (texto) / 3:1 (icono) |
| `--border-strong` sobre `--surface` (muestra) | 3,68:1 | 4,34:1 | 3:1 |
| `--warning` sobre `--warning-surface` (banner) | 4,96:1 | 6,99:1 | 4,5:1 (solo icono/filete; el texto va en `--fg`) |
| `--focus` sobre `--surface-sunken` (selección) | 6,59:1 | 10,35:1 | 3:1 |

- `--muted` sobre `--surface` (5,34/7,15) se usa en la meta del panel y la barra.
- `--warning` sobre `--surface` (5,66/9,05) para el candado de capa bloqueada.
- `--muted` sobre `--surface-sunken` **no** se usa en texto fino dentro del mapa.
- Los rellenos de capa con opacidad < 100 % no son el único indicador: el borde
  de la geometría se pinta con la opacidad de la capa y el contorno de selección
  garantiza 3:1. El relleno es una tinta decorativa; la información está en el
  borde y en el panel.

### 9.4 Matriz de temas

| Elemento | Claro | Oscuro |
|---|---|---|
| Cabecera / banda / panel | `--bg` y `--surface` | igual por roles |
| Herramienta activa | arena `--selection` + texto tinta | arena oscura + texto claro |
| Capa activa | verde claro `--accent-surface` + filete bosque | verde profundo + filete bosque claro |
| Filas ocultas/bloqueadas | texto `--muted` + palabras «Oculta»/«Bloqueada» | igual |
| Lienzo y placas | hundido + placas elevadas | idéntico por roles |
| Guardado | verde/ámbar/rojo de estado | tonos claros de estado |
| Banner de conflicto | ámbar claro + texto tinta | ámbar profundo + texto claro |
| Diálogos y menús | elevados + sombra | elevados + sombra profunda |

- Ninguna superficie ni texto puede quedar invisible en ningún tema. Prohibido
  `opacity` para deshabilitar; se usan `--disabled-*`.

---

## 10. Accesibilidad

### 10.1 Estructura, landmarks y encabezados

- `main` (shell) → editor. `header` para la barra, `section` para la etapa
  (`aria-labelledby="wc-map-title"`), `aside` para el panel
  (`aria-label="Capas y propiedades"`), `section` para capas y propiedades
  (cada una con su `h3`).
- `h1` = mundo (barra superior); `h2` = nombre del mapa; `h3` = «Capas» y
  «Propiedades»; `h4` = vacíos internos. Sin saltos.
- Los grupos de la banda son `role="group"` con `aria-label`; los mandos,
  `<button>` nativos.

### 10.2 Orden de tabulación

1. «Volver a los mapas».
2. Identidad no enfocable.
3. Banda: herramientas (solo habilitadas) → historial → guardar → exportar →
   importar → zoom → encuadrar → paneles.
4. Banner de conflicto (si existe): sus tres acciones.
5. Lienzo (un tab stop).
6. Panel de capas: «Nueva capa» → por fila: ojo → botón de capa → menú `⋯` →
   candado.
7. Propiedades: encabezado plegable → estilo (relleno, borde, grosor, opacidad,
   restablecer) → acciones de la feature.
8. Ayuda y «Atajos».

- El DOM coincide con el orden visual. El panel plegado usa `hidden`, no
  `display:none` por CSS suelto, para retirarlo del orden.

### 10.3 Regiones vivas y anuncios

- Un único anunciador con el texto ya formateado desde `messages`; nunca se
  concatenan fragmentos.
- Anuncios definidos en §6.2, §5.2 y §5.4. El autoguardado rutinario se anuncia
  como mucho una vez cada 30 s; el error y el conflicto, siempre (`assertive`).
- La visibilidad y el bloqueo se anuncian una vez; no se duplican con el toast.
- Los éxitos de exportar/importar van al toast global (`role="status"`); los
  errores, inline en el diálogo (`role="alert"`).
- El cambio de herramienta no se anuncia por sí mismo (el `aria-pressed` ya lo
  comunica); sí se anuncia el cambio forzado a «Seleccionar».

### 10.4 Formularios y controles

- Todos los campos con etiqueta visible, ayuda y error asociados
  (`aria-describedby`), `aria-invalid` cuando aplica.
- `aria-keyshortcuts` en los mandos con atajo y en el lienzo, en formato ARIA
  (`Control+Z`, `Control+Shift+Z`, `Control+S`, `Delete`, `Escape`); el texto
  visible de ayuda usa «Ctrl+Mayús+Z / Ctrl+Y».
- Los mandos deshabilitados no reciben foco; su motivo es visible.
- El color no es el único indicador: palabras «Activa», «Oculta», «Bloqueada»,
  iconos con nombre y `aria-pressed`.

### 10.5 Foco y teclado

- Foco visible global (`--focus`, 2 px + 2 px); en el lienzo, el anillo va en el
  marco. Ningún `outline: none` sin sustituto.
- Reglas de foco:
  - Crear capa → foco al botón de la capa nueva.
  - Renombrar → foco al botón de la fila al cerrar.
  - Eliminar capa → foco a la capa siguiente o a «Nueva capa».
  - Seleccionar feature → el foco **no** se mueve; se anuncia.
  - Borrar feature → foco al lienzo.
  - Deshacer/rehacer → el foco no se mueve; se anuncia el cambio.
  - Conflicto → el foco no se mueve; `role="alert"` lo anuncia y las acciones
    están en el siguiente Tab.
  - Cerrar diálogos → foco al disparador (comportamiento del `Dialog`).
- Diálogos: trampa de foco nativa, `Escape` cierra si no hay operación,
  `dismissible={false}` mientras escribe/importa, foco inicial en el primer campo
  o en Cancelar (destructivos).

### 10.6 Lienzo y equivalente textual

- `role="application"` con nombre, descripción, un tab stop y `aria-keyshortcuts`.
- El equivalente textual es: la lista de capas (nombre, tipo, recuento,
  visibilidad y bloqueo), la capa activa y el panel de propiedades de la feature
  seleccionada (tipo, capa, vértices, coordenadas). No se enumeran las 2.000
  features una a una: es un límite declarado, no un fallo silencioso (la
  selección por teclado de features llega en #155).
- La ayuda visible explica el dibujo por teclado mínimo: `Intro`, `Esc` y las
  letras de herramienta; el dibujo complejo con ratón queda como limitación
  documentada (ADR 0034).

### 10.7 Movimiento y contraste

- `prefers-reduced-motion: reduce`: zoom/encuadre instantáneos (`duration: 0`,
  `fadeDuration: 0`), sin transición de plegado del panel, sin pulso de
  esqueletos, sin animación de banner/toast propia. La cámara cambia igual.
- Sin animaciones en bucle ni parallax. El movimiento solo explica cambios
  (panel que se pliega, lienzo que se reencuadra).
- axe sin errores críticos en Claro y Oscuro, con una feature seleccionada, con
  capa bloqueada y con el banner de conflicto.

---

## 11. Microcopy (claves propuestas)

Namespace `messages.maps.editor`, junto a `maps.viewer`. Las claves con
`{count}` usan plurales ICU; números y fechas con `Intl`. Las funciones de
plantilla existen para no concatenar en componentes.

```ts
editor: {
  back: 'Volver a los mapas',
  loading: 'Preparando el editor…',
  fallbackTitle: 'Mapa',
  canvasLabel: (name: string): string => `Editor del mapa «${name}»`,
  help:
    'Flechas: mover. Más y menos: acercar y alejar. Esc cancela el dibujo o la selección. Funciona sin conexión.',
  shortcuts: {
    open: 'Atajos',
    title: 'Atajos del editor',
    close: 'Cerrar',
    keys: {
      tools: 'V · P · L · G · R · C',
      undo: 'Ctrl+Z',
      redo: 'Ctrl+Mayús+Z · Ctrl+Y',
      save: 'Ctrl+S',
      delete: 'Supr',
      cancel: 'Esc',
      finish: 'Intro',
      pan: 'Flechas · Espacio + arrastrar',
      zoom: '+ · -',
      fit: '0',
      reorder: 'Alt+↑ · Alt+↓',
    },
    rows: {
      tools: 'Seleccionar, punto, línea, polígono, rectángulo y círculo',
      undo: 'Deshacer',
      redo: 'Rehacer',
      save: 'Guardar ahora',
      delete: 'Borrar el elemento seleccionado',
      cancel: 'Cancelar el dibujo o deseleccionar',
      finish: 'Terminar el dibujo (Intro)',
      pan: 'Mover el mapa',
      zoom: 'Acercar y alejar',
      fit: 'Encuadrar el mapa',
      reorder: 'Subir o bajar la capa con foco',
    },
  },
  toolbar: {
    drawGroup: 'Herramientas de dibujo',
    historyGroup: 'Historial',
    documentGroup: 'Archivo del mapa',
    viewGroup: 'Vista del mapa',
    panelsGroup: 'Paneles del editor',
    select: 'Seleccionar',
    point: 'Punto',
    line: 'Línea',
    polygon: 'Polígono',
    rectangle: 'Rectángulo',
    circle: 'Círculo',
    undo: 'Deshacer',
    redo: 'Rehacer',
    save: 'Guardar ahora',
    export: 'Exportar…',
    import: 'Importar GeoJSON en la capa activa…',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    fit: 'Encuadrar el mapa',
    panels: 'Paneles',
    withShortcut: (label: string, keys: string): string => `${label} · ${keys}`,
  },
  toolState: {
    current: (tool: string): string => `Herramienta: ${tool}`,
    drafting: (tool: string, vertices: string): string =>
      `Borrador · ${tool} · ${vertices}`,
    vertices: { one: '{count} vértice', other: '{count} vértices' },
    selected: { one: '{count} elemento seleccionado', other: '{count} elementos seleccionados' },
    cancelDraftHint: 'Esc cancela el borrador.',
  },
  layers: {
    panelLabel: 'Capas y propiedades',
    title: 'Capas',
    summary: (visible: string, total: string): string =>
      `${visible} de ${total} capas visibles`,
    orderNote:
      'Arriba se pinta encima. Ocultas: no se dibujan ni seleccionan. Bloqueadas: se ven, no se editan.',
    new: 'Nueva capa',
    emptyTitle: 'Este mapa no tiene capas',
    emptyDescription: 'Crea una capa para empezar a dibujar.',
    limit: (max: string): string =>
      `Este mapa ya tiene el máximo de ${max} capas.`,
    items: { one: '{count} elemento', other: '{count} elementos' },
    active: 'Activa',
    hidden: 'Oculta',
    locked: 'Bloqueada',
    showNamed: (name: string): string => `Mostrar la capa «${name}»`,
    hideNamed: (name: string): string => `Ocultar la capa «${name}»`,
    selectNamed: (name: string): string => `Capa «${name}»`,
    activateNamed: (name: string): string => `Hacer activa la capa «${name}»`,
    lockNamed: (name: string): string => `Bloquear la capa «${name}»`,
    unlockNamed: (name: string): string => `Desbloquear la capa «${name}»`,
    actionsNamed: (name: string): string => `Acciones de la capa «${name}»`,
    rename: 'Renombrar capa',
    moveUp: 'Subir',
    moveDown: 'Bajar',
    remove: 'Eliminar capa',
    create: {
      title: 'Crear capa',
      lead:
        'Las capas agrupan elementos del mismo tipo. El tipo no se puede cambiar después.',
      nameLabel: 'Nombre de la capa',
      namePlaceholder: 'Por ejemplo, «Costa norte»',
      nameRequired: 'Escribe un nombre para la capa.',
      nameTooLong: (max: string): string =>
        `El nombre no puede superar los ${max} caracteres.`,
      kindLegend: 'Tipo de capa',
      kindHint:
        'El tipo determina las herramientas y los elementos que admite la capa.',
      kind: {
        region: 'Regiones (polígonos, rectángulos y círculos)',
        path: 'Caminos (líneas)',
        point: 'Lugares (puntos)',
      },
      submit: 'Crear capa',
      cancel: 'Cancelar',
      pending: 'Creando la capa…',
      error: 'No se pudo crear la capa. Inténtalo de nuevo.',
      created: (name: string): string => `Se ha creado la capa «${name}».`,
    },
    renameDialog: {
      title: (name: string): string => `Renombrar «${name}»`,
      nameLabel: 'Nombre de la capa',
      hint: 'Hasta 120 caracteres.',
      submit: 'Guardar nombre',
      cancel: 'Cancelar',
      pending: 'Guardando el nombre…',
      error: 'No se pudo cambiar el nombre. Inténtalo de nuevo.',
      done: 'Nombre de la capa actualizado.',
    },
    deleteDialog: {
      title: (name: string): string => `Eliminar «${name}»`,
      body: (count: string): string =>
        `Se eliminará la capa junto con ${count}. Puedes deshacerlo con Ctrl+Z mientras esta ventana siga abierta.`,
      submit: 'Eliminar capa',
      cancel: 'Cancelar',
      pending: 'Eliminando la capa…',
      error: 'No se pudo eliminar la capa. Inténtalo de nuevo.',
      done: (name: string): string => `Se ha eliminado la capa «${name}».`,
    },
    activeHiddenNotice: (name: string): string =>
      `La capa activa «${name}» está oculta. Hazla visible para dibujar o seleccionar sus elementos.`,
    activeLockedNotice: (name: string): string =>
      `La capa activa «${name}» está bloqueada. Desbloquéala para dibujar o editar elementos.`,
    activeHiddenNoticeShort: (name: string): string =>
      `La capa activa «${name}» está oculta. Hazla visible para dibujar.`,
    activeLockedNoticeShort: (name: string): string =>
      `La capa activa «${name}» está bloqueada. Desbloquéala para editar.`,
    showActive: 'Mostrar capa',
    unlockActive: 'Desbloquear capa',
    noActiveLayer: 'Elige una capa para dibujar.',
    announcedHidden: (name: string): string => `Capa «${name}» oculta.`,
    announcedShown: (name: string): string => `Capa «${name}» visible.`,
    announcedLocked: (name: string): string => `Capa «${name}» bloqueada.`,
    announcedUnlocked: (name: string): string =>
      `Capa «${name}» desbloqueada.`,
    announcedMoved: (name: string, position: string): string =>
      `Capa «${name}» movida a la posición ${position}.`,
    announcedCreated: (name: string): string => `Capa «${name}» creada.`,
    announcedDeleted: (name: string): string => `Capa «${name}» eliminada.`,
  },
  properties: {
    title: 'Propiedades',
    activeLayer: (name: string, kind: string, count: string): string =>
      `Capa activa: «${name}» · ${kind} · ${count}`,
    kind: { region: 'regiones', path: 'caminos', point: 'lugares' },
    emptyTitle: 'Ningún elemento seleccionado',
    emptyDescription:
      'Con la herramienta Seleccionar (V), haz clic en un elemento del mapa para ver sus datos.',
    selected: 'Elemento seleccionado',
    typeLabel: 'Tipo',
    type: { point: 'Punto', line: 'Línea', polygon: 'Polígono' },
    layerLabel: 'Capa',
    verticesLabel: 'Vértices',
    coordinatesLabel: 'Coordenadas',
    longitude: 'Longitud',
    latitude: 'Latitud',
    coordinatesHint: 'Longitud y latitud, en grados decimales.',
    duplicate: 'Duplicar',
    remove: 'Borrar elemento',
    deselect: 'Deseleccionar',
    readOnlyNotice:
      'La capa de este elemento está bloqueada. Puedes consultar sus datos, pero no editarlo.',
    unlockLayer: 'Desbloquear la capa',
    announcedSelected: (type: string, layer: string, vertices: string): string =>
      `Elemento seleccionado: ${type} en «${layer}». ${vertices}.`,
    announcedDeselected: 'Ningún elemento seleccionado.',
    announcedDuplicated: 'Elemento duplicado. Arrástralo para separarlo.',
    announcedRemoved: 'Elemento borrado.',
    announcedLockedAction: (name: string): string =>
      `La capa «${name}» está bloqueada.`,
  },
  style: {
    title: 'Estilo de la capa',
    fillLabel: 'Relleno',
    strokeLabel: 'Borde',
    widthLabel: 'Grosor',
    opacityLabel: 'Opacidad',
    auto: 'Automático',
    inherited: 'Heredado del tipo.',
    roles: {
      moss: 'Musgo',
      ochre: 'Ocre',
      prussian: 'Pizarra',
      danger: 'Peligro',
    },
    pathFillHint: 'Los caminos no tienen relleno.',
    opacityHint: 'Entre el 10 % y el 100 %. Para ocultar la capa, usa el ojo.',
    widthValue: (px: string): string => `${px} px`,
    opacityValue: (percent: string): string => `${percent} %`,
    reset: 'Restablecer el estilo',
    resetAnnounced: 'Estilo de la capa restablecido.',
    commitHint: 'Los cambios se guardan al soltar el control.',
  },
  save: {
    idle: 'Sin cambios',
    dirty: 'Cambios sin guardar',
    saving: 'Guardando…',
    saved: 'Guardado',
    savedRelative: (relative: string): string => `Guardado ${relative}`,
    error: 'No se pudo guardar',
    errorDetail: 'Tus cambios siguen en esta ventana.',
    retry: 'Reintentar',
    retrying: (attempt: string, total: string): string =>
      `Nuevo intento de guardado, ${attempt} de ${total}.`,
    conflict: 'Conflicto sin resolver',
    resolveConflict: 'Resolver conflicto',
    announceSaving: 'Guardando el mapa.',
    announceSaved: 'Cambios guardados.',
    announceError: 'No se pudo guardar el mapa. Tus cambios siguen en esta ventana.',
    announceDraftSaveBlocked:
      'Hay un dibujo sin confirmar. Termínalo o cancélalo para guardarlo.',
  },
  conflict: {
    title: 'El mapa cambió en otra ventana',
    description:
      'Otra ventana guardó una versión más reciente de este mapa. No se ha sobrescrito nada: elige cómo continuar.',
    reload: 'Recargar el mapa',
    saveCopy: 'Guardar como copia',
    keepEditing: 'Seguir editando',
    reloadDialog: {
      title: 'Recargar el mapa',
      body:
        'Se descartarán los cambios sin guardar de esta ventana y se cargará la versión más reciente guardada.',
      discard: 'Descartar y recargar',
      stay: 'Seguir editando',
      pending: 'Recargando el mapa…',
      error: 'No se pudo recargar el mapa. Inténtalo de nuevo.',
    },
    copyDialog: {
      title: 'Guardar como copia',
      lead:
        'Se creará un mapa nuevo con el contenido de esta ventana. El mapa original conservará la versión más reciente.',
      nameLabel: 'Nombre de la copia',
      defaultName: (name: string): string => `${name} (copia local)`,
      submit: 'Guardar copia',
      cancel: 'Cancelar',
      pending: 'Guardando la copia…',
      error: 'No se pudo guardar la copia. Inténtalo de nuevo.',
      done: (name: string): string => `Se ha guardado «${name}».`,
    },
  },
  exit: {
    title: 'Cambios sin guardar',
    body:
      'Este mapa tiene cambios que aún no se han guardado. Si sales ahora, se perderán.',
    conflictBody:
      'Este mapa tiene un conflicto sin resolver. Si sales ahora, se perderán los cambios de esta ventana.',
    errorBody:
      'El último guardado falló. Si sales ahora, se perderán los cambios de esta ventana.',
    saveAndExit: 'Guardar y salir',
    discard: 'Descartar cambios y salir',
    stay: 'Seguir editando',
    pending: 'Guardando y saliendo…',
  },
  canvas: {
    loading: 'Preparando el editor…',
    emptyTitle: 'Este mapa todavía no tiene elementos',
    emptyDescription:
      'Elige una herramienta de dibujo y haz clic en el mapa para añadir el primero.',
    startDrawing: 'Empezar a dibujar',
    noLayersTitle: 'Este mapa no tiene capas',
    noLayersDescription: 'Crea una capa para empezar a dibujar.',
    createLayer: 'Crear capa',
    hiddenTitle: 'Todas las capas están ocultas',
    hiddenDescription: 'Activa alguna capa para ver y editar el mapa.',
    showAll: 'Mostrar todas las capas',
    drawingHint: (vertices: string): string =>
      `Haz clic para añadir vértices. Doble clic o Intro para terminar; Esc para cancelar. ${vertices}.`,
    errorTitle: 'No se pudo iniciar el editor',
    errorDescription:
      'El motor del mapa no se pudo iniciar en esta ventana. El mapa y sus datos están guardados.',
    loadErrorTitle: 'No se pudo cargar el editor',
    loadErrorDescription:
      'La aplicación no pudo leer este mapa. Vuelve a intentarlo; los datos siguen guardados en este equipo.',
    notFoundTitle: 'Este mapa ya no existe',
    notFoundDescription:
      'Puede que se haya eliminado o que su mundo ya no esté disponible. Vuelve a la lista de mapas.',
    invalidTitle: 'El mapa no se puede abrir',
    invalidDescription:
      'El documento guardado no tiene un formato válido o se guardó con una versión más reciente de la aplicación. No se ha modificado nada; actualiza World Craft o vuelve a la lista de mapas.',
    webglTitle: 'Este equipo no puede iniciar el editor',
    webglDescription:
      'El editor necesita WebGL 2 y no está disponible en esta sesión. El mapa y sus datos están guardados.',
    engineTitle: 'No se pudo iniciar el editor',
    engineDescription:
      'El motor del mapa se detuvo en esta ventana. El mapa y sus datos están guardados.',
    chunkTitle: 'No se pudo cargar el editor',
    chunkDescription:
      'El código del editor no se pudo cargar del paquete local. Reintenta o vuelve a la lista de mapas.',
    retry: 'Volver a intentar',
    recheck: 'Volver a comprobar',
    backToMaps: 'Volver a los mapas',
  },
  export: {
    title: 'Exportar el mapa',
    lead: 'Se exportan solo las capas visibles y el encuadre actual.',
    formatLegend: 'Formato',
    formats: {
      geojson: {
        label: 'GeoJSON',
        description:
          'Datos vectoriales para otras herramientas. Incluye capas visibles, geometrías y propiedades; no guarda colores ni grosores.',
      },
      svg: {
        label: 'SVG',
        description:
          'Dibujo vectorial del encuadre actual. No incluye etiquetas; las etiquetas llegarán en una próxima versión.',
      },
      png: {
        label: 'PNG',
        description:
          'Imagen del encuadre actual con al menos 1.920 px de ancho.',
      },
    },
    hiddenNote:
      'Las capas ocultas no se exportan. Si no hay capas visibles, la exportación no está disponible.',
    nameLabel: 'Nombre del archivo',
    nameHint: 'La extensión se añade automáticamente.',
    nameRequired: 'Escribe un nombre para el archivo.',
    nameTooLong: (max: string): string =>
      `El nombre no puede superar los ${max} caracteres.`,
    submit: 'Exportar',
    cancel: 'Cancelar',
    pending: 'Exportando…',
    success: (fileName: string): string =>
      `Mapa exportado como «${fileName}».`,
    error: 'No se pudo exportar el mapa. Inténtalo de nuevo.',
    tooLarge: 'El archivo es demasiado grande para el formato elegido.',
    writeError:
      'No se pudo escribir el archivo. Revisa el espacio libre del disco.',
  },
  import: {
    title: 'Importar GeoJSON',
    directNote:
      'Importar GeoJSON añade los elementos a la capa activa, sin vista previa.',
    noLayers:
      'No hay capas disponibles. Crea una capa o desbloquea una para importar.',
    items: { one: '{count} elemento', other: '{count} elementos' },
    success: (count: string, layer: string): string =>
      `Se han importado ${count} en la capa «${layer}».`,
    errors: {
      invalidJson:
        'El archivo no es un GeoJSON válido. Comprueba que sea un archivo .geojson.',
      tooLarge:
        'El archivo supera los 5 MiB. Reduce su tamaño e inténtalo de nuevo.',
      tooManyFeatures:
        'El archivo supera los 2.000 elementos. Divídelo en varios archivos.',
      multiGeometry:
        'El archivo contiene geometrías múltiples o una colección de geometrías. Esta versión solo admite una geometría simple por elemento; sepáralas en elementos individuales.',
      holes:
        'El archivo contiene polígonos con agujeros. Esta versión no los admite.',
      unsupportedGeometry: 'Solo se admiten puntos, líneas y polígonos.',
      empty: 'El archivo no contiene elementos que se puedan importar.',
      mixed:
        'El archivo mezcla puntos, líneas y polígonos. Impórtalo por tipos en capas distintas.',
      incompatibleLayer:
        'El archivo no encaja con el tipo de la capa elegida.',
      documentLimitFeatures:
        'La importación superaría el límite de 2.000 elementos del mapa. No se ha importado nada.',
      documentLimitSize:
        'La importación superaría el límite de 8 MiB del mapa. No se ha importado nada.',
      layerUnavailable:
        'La capa de destino ya no está disponible. Elige otra.',
      unknown: 'No se pudo importar el archivo. Inténtalo de nuevo.',
    },
  },
  announcedToolForced: (name: string, kind: string): string =>
    `Seleccionar activa: «${name}» es una capa de ${kind}.`,
  announcedDraftCancelled: 'Dibujo cancelado.',
  announcedDraftCommitted: 'Dibujo terminado.',
  announcedUndo: 'Cambio deshecho.',
  announcedRedo: 'Cambio rehecho.',
  announcedFit: 'Vista encuadrada.',
}
```

Deltas fuera de `editor`:

- Se eliminan `maps.viewer.plannedEdit`, `plannedBadge`, `plannedHint`,
  `editGroupLabel` y `layersNote` (o se dejan sin uso y se borran en la misma
  tarea).
- Se actualiza la lista para no prometer el editor como futuro:
  - `maps.list.lead`: «Los mapas reúnen las regiones, los caminos y los lugares
    de este mundo. Ábrelos para consultarlos y editarlos.»
  - `maps.list.emptyDescription`: «Crea un mapa para reunir las regiones, los
    caminos y los lugares de este mundo y dibujarlos en su editor.»
- Se conservan `maps.viewer.thumbnail.*` para la captura explícita del editor (o
  se mueven a `maps.editor.thumbnail.*` en la misma tarea, sin duplicar claves).
- `maps.editor.layers.create.kind` reutiliza las etiquetas «Regiones / Caminos /
  Lugares»; «Lugares» se mantiene aunque el tipo sea `point` (ratificado en la
  validación del plan).

---

## 12. Atributos estables para E2E

Contrato; los valores no dependen del idioma ni del tema.

| Atributo | Dónde | Valores |
|---|---|---|
| `data-editor-status` | raíz `.wc-map-editor` | `loading` \| `ready` \| `empty` \| `error` \| `not-found` \| `invalid` \| `webgl` \| `engine` |
| `data-map-ready` | raíz | `"true"` cuando el motor y el documento están listos; ausente si no |
| `data-save-state` | raíz y barra de guardado | `idle` \| `dirty` \| `saving` \| `saved` \| `error` \| `conflict` |
| `data-feature-count` | raíz | entero sin formatear (p. ej. `128`) |
| `data-layer-count` | raíz | entero sin formatear |
| `data-active-tool` | raíz | `select` \| `point` \| `line` \| `polygon` \| `rectangle` \| `circle` |
| `data-selection` | raíz | `none` \| `feature` \| `drawing` |
| `data-layer-id` | `<li>` de cada capa | id opaco del documento |
| `data-feature-id` | `section` de propiedades con selección | id opaco de la feature |
| `data-active-layer-id` | raíz (añadido) | id de la capa activa o ausente |
| `data-panels` | cuerpo del editor | `open` \| `closed` |
| `data-editor-mode` | raíz (añadido) | `edit` \| `invalid` |
| `data-active` / `data-visible` / `data-locked` | `<li>` de capa (añadidos) | `"true"` \| `"false"` |
| `data-tool` | botón de herramienta (añadido) | mismo valor que `data-active-tool` |

- `data-editor-status` sustituye a `data-viewer-status` de #153; `data-map-ready`
  se conserva con el mismo significado (`"true"` cuando el motor está listo).
- Los contadores visibles usan `Intl`; los atributos, el entero crudo. Ambos
  salen del **documento en memoria**, no del resumen del servidor: tras dibujar,
  duplicar o importar se actualizan al instante, antes de guardar.
- `data-feature-count` se actualiza al confirmar un dibujo, duplicar, borrar e
  importar (no mientras se dibuja).
- `data-save-state` cambia a `dirty` en el primer cambio confirmado (no durante
  un borrador ni un arrastre de estilo sin soltar).

---

## 13. Criterios de aceptación visual

1. **Sin scroll horizontal de página** a 1024×700, 1280×800 y 1600×900, con rail
   expandido y plegado:
   `document.documentElement.scrollWidth <= window.innerWidth`.
2. A 1024 expandido la columna del lienzo mide **≥ 480 px** de ancho (≈474 px
   dibujables) y **≥ 288 px** de alto (≥ 320 sin banner de conflicto).
3. La banda cabe en una fila a 1024/1280/1600 con densidad cómoda; solo envuelve
   con escala de texto grande y sin recortar ni solapar botones.
4. Ningún texto se sale de su contenedor con: nombre de mapa de 120 caracteres,
   nombre de capa de 120 caracteres, 64 capas, fecha larga y un nombre sin
   espacios. Los nombres no se truncan con ellipsis.
5. La lista de capas desplaza en vertical con 64 capas; la cabecera y la nota no
   se desplazan; el anillo de foco no se recorta.
6. **Ningún texto se pinta directamente sobre el mapa**; todas las placas y
   avisos van sobre `--surface-raised` o fuera del lienzo.
7. Herramienta activa identificable sin color: `aria-pressed` + fondo de
   selección + filete inferior; capa activa con la palabra «Activa»; capa oculta
   con «Oculta»; bloqueada con «Bloqueada».
8. Ambos temas: todos los estados de guardado, banner, aviso de capa, capa activa
   y mandos deshabilitados visibles y con AA. Ningún elemento con `opacity` para
   deshabilitar.
9. Selección visible sobre cualquier relleno de capa (halo `--surface-raised` +
   `--focus`), también con las cuatro combinaciones de tema y rol.
10. Cambio de tema **sin recrear** el mapa ni mover la cámara; se actualizan
    fondo, capas, selección y colores de estilo con `setPaintProperty`.
11. Con `prefers-reduced-motion: reduce`, el plegado del panel, el zoom, el
    encuadre y los esqueletos son instantáneos.
12. axe sin errores críticos en: editor vacío, editor con selección, capa
    bloqueada, conflicto y ambos temas.
13. Solo teclado: abrir un mapa, cambiar de herramienta, mover el mapa, dibujar
    un punto, seleccionar, duplicar, borrar, deshacer, guardar (Ctrl+S), plegar
    el panel, ocultar/bloquear una capa y exportar (diálogo) sin ratón.
14. El foco nunca se pierde al crear/renombrar/eliminar capas ni al cerrar
    diálogos.
15. Exportar/Importar no muestran rutas del sistema en ningún estado, ni en
    errores, ni en toasts.
16. El editor funciona sin conexión; no hay peticiones de red ni estado de red.

---

## 14. Notas de implementación y piezas

| Pieza | Estado | Base |
|---|---|---|
| `pages/map-viewer-page.tsx` → `map-editor-page.tsx` (o equivalente) | Adaptación | Carga y estados de #153 |
| `pages/map-viewer-view.tsx` → `map-editor-view.tsx` | Adaptación | Barra y composición de #153 |
| `components/maps/map-toolbar.tsx` | Nuevo | `Button`/`IconButton`/`Menu`; grupos `role="group"` |
| `components/maps/map-layers-panel.tsx` | Adaptación | Fila editable con ojo/candado/menú; `Checkbox` deja de ser la fila |
| `components/maps/map-layer-dialogs.tsx` (crear/renombrar/eliminar) | Nuevo | `Dialog` + `TextField` + `RadioGroup` |
| `components/maps/map-properties-panel.tsx` | Nuevo | `DisclosureSection` + `dl` + botones |
| `components/maps/map-style-controls.tsx` | Nuevo | `SelectField` + `input[type=range]` nativo |
| `components/maps/map-conflict-banner.tsx` | Nuevo | Banner no modal + diálogos de recarga/copia |
| `components/maps/map-export-dialog.tsx` | Nuevo | `Dialog` + `RadioGroup` + `TextField` |
| `components/maps/map-import-dialog.tsx` | Nuevo | `Dialog` + `SelectField` + estados |
| `components/maps/map-icons.tsx` | Extracción | Mover `ZoomIn/ZoomOut/Fit` duplicados de `map-viewer-view.tsx`; añadir cursor, punto, línea, polígono, cuadrado, círculo, deshacer, rehacer, guardar, exportar, importar, ojo, candado, panel |
| `.wc-map-plate` | Extracción | Clase compartida de placa (hoy `.wc-map-viewer__plate`) para el visor y el editor |
| `hooks/use-map-editor.ts` (+ `use-map-autosave`, `use-map-history`) | Nuevo | Hook de MapLibre/Terra Draw, documento, historial y guardado |
| `maps/selection-style.ts` | Nuevo | Capas de estilo de selección/vértices/borrador |
| `.wc-map-swatch` | Extracción | Compartida con el visor (#153) para no duplicar la muestra |

- **Iconos**: SVG inline de 16/20/24 px con trazo 1,6 y `currentColor`; sin
  librería nueva. Los iconos decorativos van `aria-hidden`; los botones llevan
  `label`.
- **CSS**: todo el editor en `maps.css` bajo `.wc-map-editor`, con las variables
  locales de §9.2. Sin hex; sin overrides de tema salvo necesidad documentada.
- **MapLibre/Terra Draw**: el documento manda; la capa de selección se inserta
  por encima de las capas de documento y del prefijo de Terra Draw; al activar
  una feature se excluye de la fuente MapLibre para no duplicar el render (plan,
  decisión 7). El tema se aplica con `setPaintProperty`/`setLayoutProperty`, no
  con `setStyle`.
- **Historial**: el borrador vive fuera del historial; los sliders usan estilo
  borrador y confirmación agrupada (§5.5). La UI de deshacer/rehacer refleja
  `canUndo`/`canRedo` con `disabled`.
- **Autoguardado**: debounce 1200 ms, maxWait 5000 ms, una escritura en vuelo,
  `baseRevision`; estados y reintentos de §6. La UI no serializa en cada tecla.
- **Exportación/importación**: main abre el diálogo nativo y devuelve solo
  `{status, fileName}` / `{status, fileName, features}`; el renderer nunca
  recibe rutas. La UI valida compatibilidad de geometrías y límites antes de
  aplicar (§7.2).
- **Manual**: esta pantalla cambia lo que el usuario hace; el manual debe
  actualizar el capítulo de mapas (editor, capas, bloqueo, autoguardado,
  conflicto, exportación/importación) y retirar «el editor llegará».
- **Sistema de diseño**: actualizar §9 (componentes: barra de instrumentos, fila
  de capa editable, panel de propiedades de feature) y §10.10 al implementar.

---

## 15. Decisiones

1. **D-154-01 — Versión posterior = `invalid`**: ratificado en QA. Un documento
   v3+ devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION` y cae en `invalid`
   (`data-editor-mode="invalid"`); no hay vista de consulta en #154 y los datos
   no se tocan. La consulta queda fuera de alcance.
2. **D-154-02 — Barra como `role="group"`**, no `role="toolbar"` con roving
   tabindex: predecible, compatible con los atajos de letra y con el patrón ya
   usado en #153.
3. **D-154-03 — Punto, línea y polígono panean con el arrastre izquierdo y
   añaden vértice con el clic; rectángulo y círculo usan el arrastre para
   definirse**; el botón derecho/medio y `Espacio` + arrastre panean siempre.
   Evita un modo «sin paneo» y mantiene el dibujo con ratón.
4. **D-154-04 — Panel fijo por anchos (240/280/320) y plegable**, sin separador
   arrastrable ni persistencia de ancho.
5. **D-154-05 — La lista muestra las capas de arriba abajo como se pintan**
   (la primera fila queda encima); el documento conserva su orden y «Subir»
   acerca al frente. Se explica en la nota del panel.
6. **D-154-06 — Opacidad de capa 10–100 % en la UI**; para invisibilidad total se
   usa el ojo. El esquema puede guardar 0, pero la UI no lo ofrece.
7. **D-154-07 — Estilo por capa con `SelectField` nativo + sliders**, no una
   rejilla de muestras: cabe a 240 px, es accesible y evita controles de color
   libres.
8. **D-154-08 — Confirmación de estilo agrupada** (600 ms y al soltar) para no
   generar un paso por píxel ni por pulsación de flecha.
9. **D-154-09 — Autoguardado con anuncios moderados**: `saved` se anuncia como
   mucho una vez cada 30 s; los guardados manuales, recuperaciones, capas,
   selección y edición, en `polite`; error y conflicto, en `assertive`.
10. **D-154-10 — Importación por compatibilidad de tipo de capa**, con errores
    legibles por código y sin mezclar geometrías en una sola capa.
11. **D-154-11 — La captura de miniatura se conserva** en el menú `⋯` de la
    barra; no se elimina una función visible de #153.
12. **D-154-12 — Se retiran** el botón «Editar» previsto, la ayuda de visor y la
    nota «La visibilidad no se guarda»; la visibilidad pasa a ser una operación
    con historial y autoguardado.

---

## 16. Hallazgos y riesgos

- **[ALTO] Banda a 1024 con rail expandido y escala grande** — 15 mandos pueden
  envolver y empujar el lienzo; un ancho mal calculado provoca scroll horizontal.
  — Iconos de 32 px, grupos con `role="group"`, `flex-wrap`, anchos en `rem` y
  `min-width:0`; probar 1024 con escala «grande».
- **[ALTO] Selección sobre rellenos de capa** — un contorno de un solo color
  puede quedar por debajo de 3:1 sobre un relleno claro u oscuro. — Halo de 3 px
  `--surface-raised` + línea `--focus`; probar los cuatro roles en ambos temas
  (obligatorio).
- **[ALTO] Texto sobre el mapa** — cualquier etiqueta o control flotante queda
  ilegible sobre colores arbitrarios. — Prohibido: placas opacas o texto fuera
  del lienzo; el aviso de capa va en la barra de estado y en el panel.
- **[ALTO] Estados de guardado con contraste insuficiente** — verde/ámbar sobre
  superficie. — Parejas medidas en §9.3 (`--bg`: 5,73/10,37; 5,37/9,80;
  6,07/8,93; `--surface`: 6,03/9,58; 5,66/9,05; 6,40/8,24) y añadidas al test de
  tokens.
- **[ALTO] Historial por píxel/tecla en los sliders** — llenaría los 50 pasos y
  haría inútil deshacer. — Estilo borrador + confirmación agrupada de 600 ms y
  al soltar/blur; `Esc` revierte.
- **[MEDIO] Panel de 240 px con nombres largos y controles** — la fila puede
  desbordar. — Fila en dos líneas (ojo/nombre/menú; candado/meta), `min-width:0`,
  `overflow-wrap:anywhere`, scroll interno y sin ellipsis.
- **[MEDIO] Orden de capas invertido respecto al visor** — confusión entre la
  lista y el documento. — Nota fija «Arriba se pinta encima», botones «Subir /
  Bajar» y anuncio con la posición; E2E usa `data-layer-id`, no el índice.
- **[MEDIO] Banner de conflicto a 700 px de alto** — puede comprimir el lienzo.
  — Banner compacto (≤ 64 px), descartable con «Seguir editando», lienzo mínimo
  de 288 px y page scroll vertical permitido.
- **[MEDIO] Duplicar deja la copia exactamente encima** — el usuario puede creer
  que no ha pasado nada. — Selección automática de la copia + anuncio «Arrástralo
  para separarlo»; valorar un desplazamiento determinista en una issue futura,
  nunca por píxeles de pantalla.
- **[MEDIO] Capa activa oculta/bloqueada** — el usuario no entiende por qué no
  dibuja. — Aviso visible con acción en la barra de estado, detalle en
  Propiedades, mandos deshabilitados con el aviso como descripción y anuncio al
  cambiar.
- **[MEDIO] Lectura de documentos de versión posterior** — no hay vista de
  consulta. — D-154-01 ratificada: el documento cae en `invalid`, el editor no
  se monta y los datos no se tocan.
- **[BAJO] Accesibilidad del lienzo** — no se enumeran features una a una. —
  Equivalente en capas + propiedades de la selección + ayuda; limitación
  declarada y cubierta en #155.
- **[BAJO] Reutilización de iconos** — `ZoomIn/ZoomOut/Fit` están duplicados en
  el visor. — Extraer a `map-icons.tsx`; no introducir dependencias.
- **[BAJO] Nota de visibilidad del visor** — si el visor se conserva, su nota
  «La visibilidad no se guarda» queda obsoleta. — Retirar/reemplazar en la misma
  tarea y actualizar el manual.

---

## 17. Estado implementado y límites conocidos

Nota de cierre de F5/F7 y correcciones de QA (2026-11-29) para que el contrato
no prometa más de lo que hace el editor:

- **`Intro`.** `Intro` termina el borrador de línea o polígono si es válido; si
  no, conserva el borrador y lo anuncia. El lienzo se enfoca al pulsar con el
  ratón para que el atajo llegue sin tabular. No hay atajo para quitar el último
  vértice: Terra Draw 1 no expone una API pública fiable y la ayuda no anuncia
  una acción que no existe. `Esc`, `Ctrl+Z` con borrador y
  `Ctrl+Shift+Z`/`Ctrl+Y` se mantienen como en §3.3.
- **Importación directa.** El botón importa en la capa activa sin diálogo de
  vista previa: abre el diálogo nativo, valida el archivo y aplica el lote como un
  único paso. El botón se deshabilita si la capa activa está oculta o bloqueada.
  El nombre accesible y una línea de la ayuda lo dicen explícitamente; no hay
  vista previa ni paso de confirmación (es el comportamiento final, descrito en
  §7.2).
- **«Guardar como copia».** Crea y guarda la copia y avisa con un toast, pero no
  navega a ella; el usuario la abre desde la lista de mapas. La navegación
  automática de §6.3 queda pendiente.
- **Reparto de altura del panel.** Capas usa `flex: 1 1 auto` con mínimo 12 rem
  y Propiedades `max-block-size: min(20rem, 32 %)`, manteniendo el scroll interno
  de ambas secciones. A 1280×800 la lista muestra al menos tres filas completas
  con tres capas.
- **Documento v3+ → `invalid` (decisión ratificada en QA, M2).** La lectura de un
  documento con una versión posterior devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION`
  y la pantalla cae en `data-editor-status="invalid"` con
  `data-editor-mode="invalid"`: el editor **no se monta** y el mensaje
  (`canvas.invalidTitle` / `canvas.invalidDescription`) no promete una vista de
  consulta. La consulta de §8.3 queda **fuera de #154**. Se retira del catálogo
  de `canvas` cualquier texto de consulta o de versión posterior; solo queda el
  aviso `invalid`, para que la interfaz no anuncie una función que no existe.
  Esta nota es la fuente para que documentation-sync actualice el ADR 0035, el
  manual y el formato portable.
- **Ajustes de QA en layout.** El scroll de Propiedades vive solo en el cuerpo
  (la cabecera no encoge y el título no se recorta), el rango nativo ya no
  aporta 2 px de scroll horizontal, la nota de capas envuelve sin puntos
  suspensivos y el banner de conflicto se compacta a 1024×700 (≤ 64 px de alto,
  lienzo ≥ 288 px). Para que Capas conserve **tres filas completas** a 1280×800
  con la nota sin recortar, Propiedades se limita al **32 %** del panel.
- **Ancho y alto del lienzo a 1024×700.** El **ancho** de la columna es de
  **480 px** (≈474 px dibujables). El **alto** presupuestado es de ~370 px sin
  banner; con el banner de conflicto compacto midiendo **58,7 px** se queda en su
  mínimo duro de **288 px** (18 rem), subiendo a **345,9 px** al descartarlo. El
  contrato (§2.3) ya prevé ese presupuesto y la prueba acepta el alto medido,
  exigiendo que el banner no cueste más que su propia altura.
- **Barra de estado, ayuda y lista a 1024 (H2 y M3 de QA).** La barra de estado
  y la fila de ayuda son `flex: 0 0 auto`: cuando el aviso de capa oculta o
  bloqueada envuelve junto al bloque de guardado, no se comprimen ni pintan
  sobre la ayuda; la etapa conserva el alto de sus filas y la página gana scroll
  vertical. A 1024×700 la nota de capas se acorta a tres líneas y el ritmo
  vertical de cabecera, nota y fila se compacta solo a ≤1120 px, de modo que la
  lista muestra al menos una fila completa sin `line-clamp` ni contenido oculto.
- **Residual LOW aceptado por QA (conflicto + capa activa bloqueada).** A
  1024×700, si coinciden el banner de conflicto y una capa activa bloqueada, la
  lista queda en unos **93 px** frente a una fila de ~**106 px**; no hay solape
  ni scroll horizontal y el panel sigue desplazándose, sin contenido inaccesible.

---

## 18. Evidencia E2E y rendimiento (2026-11-29)

**E2E (build real, userData temporal).** QA da **PASS** en la tercera pasada y
**seguridad da PASS con 0 HIGH** en el re-chequeo: **suite completa 103/103** y
**specs de mapas 28/28**. El MEDIUM de lectura acotada de importación está
cerrado (`O_NOFOLLOW` cuando existe, `fstat` sobre el handle, lectura máxima
`maxBytes + 1` y cierre en `finally`), y los dos LOW (cabecera PNG con
IHDR/dimensiones y nombre importado sin Cf/Cc) están corregidos. Residuales LOW
aceptados: `O_NOFOLLOW` ausente en Windows (mitigado con `lstat` + `fstat`), FIFO
POSIX teórico, fallbacks de texto en main y tope PNG de 16384 a revisar si #155
sube el ancho. Verificación final: typecheck, lint, **1004 unitarias** (5
omitidas), **359 componentes**, **288 integración** (1 omitida), build y
`verify:build` en verde; la integración aislada pasó 288/288 tras un timeout del
test pesado de 8 MiB en la primera ejecución en paralelo. Solo queda la
publicación local.

| Suite | Resultado | Cobertura |
|---|---|---|
| `tests/e2e/maps.spec.ts` | **7/7** | Lista, CRUD, papelera, búsqueda, panel de capas, 500 elementos, temas, miniatura, axe y layout 1024/1280/1600 |
| `tests/e2e/map-editor.spec.ts` | **15/15** | Dibujo, selección/movimiento, vértices, deshacer/rehacer, capas, conflicto compacto, estados, `Intro`, layout, propiedades, paneles, barra de estado y lista de capas a 1024×700 |
| `tests/e2e/map-editor-persistence.spec.ts` | **1/1** | Documento y revisión tras cerrar y relanzar sobre el mismo `userDataDir` |
| `tests/e2e/map-editor-export.spec.ts` | **3/3** | GeoJSON/SVG/PNG, importación con errores y cancelación del diálogo nativo |
| `tests/e2e/map-editor-perf.spec.ts` | **1/1** | 500 elementos: carga, paneo y long tasks |
| `tests/e2e/assets-quarantine.spec.ts` | **1/1** | Sin regresión en la cuarentena de assets |

**Rendimiento (500 elementos, 3 pasadas en caliente).**

| Métrica | Umbral | Resultado final |
|---|---:|---|
| Carga (3 pasadas) | ≤ 1.500 ms | **399 / 415 / 493 ms**; mediana **415 ms** |
| Paneo p95 | ≤ 33 ms | **16,9 ms** |
| Long tasks | 0 | **0** |

Salvedad: las tres pasadas de carga son **en caliente**. La evidencia nueva
`coldStart.reloadOpenMs` mide **968 ms** (rango observado **968–991 ms**) tras
`page.reload()` y reabrir el mapa sin resembrar el documento; también queda por
debajo del umbral de 1.500 ms.
Entorno: Windows, Electron 45.3.4, 10 núcleos y `deviceMemory` 16. La evidencia
está en `test-results/qa-154/perf.json`; las capturas de la matriz de temas,
estados y layout están en `test-results/qa-154/` (carpeta **gitignored**, no se
versiona).
