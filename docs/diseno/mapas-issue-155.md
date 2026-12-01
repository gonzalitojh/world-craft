# Contrato UI/UX — #155 «Mapas M2-02c: etiquetas, herramientas avanzadas y exportación cartográfica»

> **Issue:** #155 — sub-issue de #81 (M2-02c).
> **Fecha:** 2026-11-30.
> **Estado:** contrato de diseño **vinculante para `tdd-ddd-architect`**. No
> implementa código ni CSS de producción; fija layout, componentes, estados,
> tokens, textos y criterios de aceptación visual. Se puede implementar sin
> volver a decidir diseño.
> **Base:** [ADR 0034](../adr/0034-editor-mapas-m2-02.md) (fases y límites),
> [ADR 0035](../adr/0035-documento-estilo-mapa-v2.md) (documento/estilo v2) y el
> plan aprobado de `task-architect` en `tasks/task-issue-155.json` (2026-11-30;
> documento y estilo v3, etiquetas sin glifos remotos, fondo raster por IPC,
> agujeros de solo lectura, `Multi*` aplanado, teclado AA, exportación a extensión
> completa y medición de 2.000). El
> [ADR 0036](../adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md) (D-060) es
> la contraparte arquitectónica de este contrato.
> **Antecedente:** [contrato de #154](mapas-issue-154.md). Este documento
> **extiende** el editor base y **sustituye** las cláusulas que dejan de ser
> ciertas (§1.2). No cambia las reglas de #154 que no aparecen en esa tabla.
> **Addendum posterior (2026-12-01):** [selector de distancia/área de
> #162](mapas-issue-162.md), que añade el modo explícito de medida sobre §3.3,
> §6.1 y §9.3 sin modificar ninguna decisión de este contrato.
> **Sistema:** [sistema de diseño v2](sistema-de-diseno.md), tokens de
> `src/renderer/styles/tokens/*.css`, componentes de `src/renderer/components/*`.
> Sin dependencias nuevas.

## 0. Resumen y principios

#155 convierte el editor base en una **herramienta cartográfica**: el mapa deja
de ser solo una geometría que se edita y pasa a poder rotularse, medirse,
georreferenciar una imagen y publicarse como lámina. La pantalla no cambia de
esqueleto: se añaden instrumentos a la banda, una lista de elementos al panel y
cuatro capas de información sobre el lienzo.

1. **El mapa sigue mandando; los instrumentos se retiran.** Solo dos controles
   nuevos en la banda (Medir y el menú Cartografía). Todo lo demás vive en
   Propiedades o en diálogos. Nada de una segunda fila de herramientas.
2. **La información cartográfica es contenido, no interfaz.** Las etiquetas,
   la escala y la leyenda pueden pintarse sobre el mapa porque son **contenido
   del documento** y siempre van sobre una superficie opaca o un halo. **El texto
   de interfaz sigue prohibido sobre el mapa** (regla de #154, refinada en §11.4).
3. **Opciones explícitas, no magia.** Lo que se ve en el lienzo y lo que se
   exporta se eligen por separado: ocultar etiquetas para trabajar no las quita
   del SVG; la casilla del diálogo de exportación lo dice.
4. **Lectura y edición por teclado de verdad.** La lista de elementos, la
   inspección, el nudge y las coordenadas editables cumplen el mínimo AA; el
   dibujo de líneas y polígonos con ratón se declara como limitación visible
   (§17), no se disimula.
5. **Un dato, un sitio.** Etiqueta, fondo y límites viven en el documento/estilo
   v3 (ADR 0036). Los toggles de vista (etiquetas visibles, escala, leyenda,
   ajuste) son de sesión y no ensucian el documento ni el historial.
6. **Precisión sin ruido.** El ajuste se comunica con un punto y guías cortas
   (≤ 2, ≤ 200 px, sin animación). La medida se lee en la barra de estado, nunca
   como texto flotante sobre el mapa.
7. **Honestidad.** No hay teselas, estilos remotos, PDF, colaboración, dibujo
   poligonal por teclado ni edición de agujeros. Se dice en la interfaz, en el
   manual y en §17; no se muestran controles deshabilitados sin explicación.
8. **Dos temas, una cartografía.** Todo color es un rol; el halo, las guías, la
   escala y la leyenda se resuelven en Claro y Oscuro sin overrides nuevos.

---

## 1. Alcance y deltas sobre #154

### 1.1 Lo que entra

- **Etiquetas** por elemento (texto 1–200, tamaño 8–48 px, color de rol AA,
  halo) con visibilidad global de sesión; render en editor y export (la
  miniatura no incluye la composición cartográfica, §16.1).
- **Ajuste (snap) y guías de alineación** discretas; **multiselección** con
  elemento primario editable y selección secundaria.
- **Medida** de distancia y área, lectura en la barra de estado; **escala
  gráfica** y **leyenda** como placas opacas del lienzo y del export.
- **Fondo raster** local, georreferenciado con límites y opacidad; estados de
  carga, error y asset ausente.
- **Teclado AA**: lista de elementos, inspección, nudge, coordenadas lon/lat y
  añadir punto.
- **Exportación** a extensión actual o completa, con etiquetas, escala y leyenda
  opcionales y avisos de límite del raster.
- **Política `Multi*`/agujeros** visible: `Multi*` se aplana con aviso; los
  agujeros se ven y no se editan; `GeometryCollection` se rechaza con mensaje
  propio.

### 1.2 Cláusulas de #154 que este contrato sustituye

| #154 | Cambio en #155 |
|---|---|
| §1.3 «Sin etiquetas, snap, alineación, medida, escala, leyenda ni fondo raster» | **Se implementan**; dejan de ser «fuera de alcance» y de estar «previstas» en el manual. |
| §3.2 Banda de 15 mandos | **17 mandos**: se añade el grupo **Cartografía** con «Medir» y el menú «Cartografía» (§3). |
| §4.4 `aria-keyshortcuts` del lienzo | Se añaden `M`, `A`, `[`, `]` y el nudge con flechas (§9.2). |
| §5.1 Propiedades `max-block-size: 32 %` | **50 % hasta 1279 px, 55 % desde 1280 px y 60 % desde 1520 px**; Capas mínimo 8,5 rem (≤1120 y ventanas bajas) y 16,5 rem desde 1121 px con ≥760 px de alto (tres filas); la lista y los detalles tienen scroll propio (§8.1). |
| §5.4 Coordenadas no editables | **Editables para `Point`** con 7 decimales, `Intro`/blur y `Esc` (§8.3). |
| §5.4 «Ningún elemento seleccionado» es el único vacío | Se añade la lista de elementos de la capa activa (§8.2). |
| §7.1 SVG «No incluye etiquetas; llegarán…» | **Se retira**; el SVG incluye etiquetas, escala, leyenda y raster según las opciones (§10). |
| §7.2 Errores de importación de `Multi*` y agujeros | **Cambian**: `Multi*` se aplana con aviso, los agujeros se aceptan y `GeometryCollection` tiene mensaje propio (§10.6). |
| §10.6 «la selección por teclado llega en #155» | **Se entrega** (§8.2, §9). |
| §13.6 «Ningún texto se pinta directamente sobre el mapa» | **Se matiza**: las etiquetas de contenido y las placas de escala/leyenda son la excepción declarada, con halo o superficie opaca y AA (§11.4). |
| §16 riesgo «etiquetas ilegibles» | Se resuelve con halo obligatorio (fino o reforzado) y roles AA (§4.4). |
| §17 «límite de lectura de documentos v3» | El documento/estilo pasa a **v3**; la lectura v1/v2 se migra; el detalle es de ADR 0036. |

### 1.3 Fuera de alcance visible

- Sin dibujo de líneas/polígonos por teclado; sin edición de vértices de
  agujeros; sin PDF ni impresión; sin teselas, glifos, sprites o estilos remotos;
  sin colaboración, cuentas ni nube; sin rotación/inclinación del mapa.
- Sin multiselección entre capas distintas (§5.4).
- Sin detección de colisiones, rotación ni ajuste de línea base de etiquetas.
- Sin historial de medidas ni medidas en el documento/export.
- Sin fuente configurable para etiquetas: usan `--font-ui` (§4.3).

---

## 2. Composición y ventana

### 2.1 Deltas estructurales

```text
div.wc-map-editor
├─ header …                                   (sin cambios, #154)
├─ div.wc-map-editor__toolbar
│  ├─ group «Herramientas de dibujo»          (sin cambios)
│  ├─ group «Historial»                       (sin cambios)
│  ├─ group «Archivo del mapa»                (sin cambios)
│  ├─ group «Vista del mapa»                  (sin cambios)
│  ├─ group «Cartografía»                     (NUEVO)
│  │  ├─ IconButton conmutador «Medir»         (M)
│  │  └─ Menu «Cartografía»                    (disparador de icono)
│  │     ├─ menuitemcheckbox «Mostrar etiquetas»
│  │     ├─ menuitemcheckbox «Escala gráfica»
│  │     ├─ menuitemcheckbox «Leyenda»
│  │     ├─ menuitemcheckbox «Ajuste»
│  │     └─ menuitem «Fondo del mapa…»
│  └─ group «Paneles del editor»              (sin cambios)
├─ [banner de conflicto]                      (sin cambios)
├─ div.wc-map-editor__body
│  ├─ section.wc-map-editor__stage
│  │  ├─ div.wc-map-viewer__canvas-frame       (position:relative; overflow:hidden)
│  │  │  ├─ div.wc-map-viewer__canvas          (MapLibre: raster → vectores → guías/snap/medida)
│  │  │  ├─ svg.wc-map-editor__labels          (NUEVO; DOM/SVG, pointer-events:none)
│  │  │  ├─ div.wc-map-editor__legend          (NUEVO; placa opaca, pointer-events:none)
│  │  │  ├─ div.wc-map-editor__scale-bar       (NUEVO; placa opaca, pointer-events:none)
│  │  │  └─ placas de carga/vacío de #154
│  │  ├─ div.wc-map-editor__statusbar          (añade medida / multiselección / aviso de fondo)
│  │  ├─ [aviso de fondo ausente]              (NUEVO, dentro de la barra de estado)
│  │  └─ p.wc-map-viewer__help … + «Atajos»
│  └─ aside.wc-map-editor__panel
│     ├─ section.wc-map-editor__layers         (sin cambios)
│     └─ section.wc-map-editor__properties     (reestructurada, §8)
│        ├─ header «Propiedades»
│        ├─ p resumen de la capa activa
│        ├─ section «Elementos de la capa»     (NUEVO, listbox con scroll propio)
│        ├─ div.wc-map-editor__details         (scroll propio: selección, etiqueta,
│        │                                     coordenadas, acciones y estilo)
└─ div.wc-map-editor__announcer[aria-live]     (sin cambios)
```

- **Dentro del lienzo, orden de pintado (de abajo arriba):** fondo → raster →
  capas vectoriales → selección → guías de alineación → indicador de ajuste →
  medida → **etiquetas SVG** → **escala/leyenda** → placas de estado →
  marco/anillo de foco. Las placas de escala y leyenda nunca tapan una placa de
  estado: las placas de estado se centran y las nuevas van a las esquinas, y si
  el lienzo es muy bajo (< 320 px) la leyenda se reduce a 4 filas.
- **Nada de texto de interfaz sobre el mapa.** La escala, la leyenda y la medida
  (en la barra) son la única información nueva sobre el lienzo y van sobre
  `--surface-raised` o fuera de él. Las etiquetas son contenido con halo (§11.4).

### 2.2 Banda: por qué solo dos controles

A 1024 px con rail expandido, la banda dispone de **736 px** y ya alberga 15
mandos de 32 px con filetes. Añadir seis conmutadores (etiquetas, medida,
escala, leyenda, ajuste, fondo) obligaría a envolver siempre y a perder ~44 px
de lienzo a 700 px de alto. Por eso:

- **Medir** es un conmutador visible (acción frecuente y modo del lienzo).
- El resto se agrupa en el **menú Cartografía** (2 clics, pero el ajuste está
  activo por defecto y los overlays arrancan apagados).
- Se conserva la regla de #154: iconos de 32×32, tooltip con el atajo, grupos
  `role="group"` y ningún texto visible en la banda.

Con 17 mandos la banda cabe en una fila a 1024 con escala de texto normal; con
escala «grande» envuelve (permiso de #154 §2.3) y la página gana scroll vertical,
nunca horizontal. **Criterio:** a 1024×700 sin envolver, la banda no supera una
fila; si envuelve, el lienzo no baja de **288 px** de alto.

### 2.3 Presupuesto del panel derecho

#154 reservaba el 32 % a Propiedades para que Capas mostrara tres filas a
1280×800. #155 añade una lista de elementos y controles de etiqueta y
coordenadas; con el 32 % no caben. Reparto **implementado y verificado**:

| Ventana (rail expandido) | Alto del panel | Propiedades (máx.) | Capas (mín.) | Filas de capas | Filas de elementos | Detalles (mín.) |
|---|---:|---:|---:|---:|---:|---:|
| 1024×700 | ≈ 446 px | **50 %** | **8,5 rem** | ≥ 1 completa | ≥ 2 | **5 rem** (80 px) |
| 1280×800 | ≈ 550 px | **55 %** | **16,5 rem** | ≥ 3 | ≥ 3 | **7,5 rem** (120 px) |
| 1600×900 | ≈ 650 px | **60 %** | **16,5 rem** | ≥ 4 | ≥ 4 | **10 rem** (160 px) |

- Propiedades mantiene su cabecera fija; el cuerpo se divide en la **lista**
  (`flex: 1 1 auto`, **máximo 4,5 rem hasta 1279 px, 6 rem desde 1280 px y 8 rem
  desde 1520 px**, scroll propio) y los **detalles** (`flex: 1 1 auto`,
  **mínimo 5 / 7,5 / 10 rem = 80 / 120 / 160 px**, scroll propio). Dos regiones
  desplazables hermanas, nunca anidadas.
- **Capas** reserva 8,5 rem a ≤1120 px y **16,5 rem desde 1121 px con al menos
  760 px de alto** (tres filas con la nota); por debajo de ese alto vuelve al
  mínimo base para no romper ventanas bajas. El panel tiene **scroll vertical de
  seguridad**: si el alto no da para el mínimo de Capas y el de detalles a la
  vez, el panel desplaza en vertical; nunca hay scroll horizontal de página.
- A 1024, con una fila de capa y el nombre de mapa en una línea, la lista de
  elementos muestra **2 filas** de 28 px y los detalles conservan **80 px**. Si
  el usuario abre el estilo de capa, desplaza dentro de los detalles.
- **E2E de referencia:** `propiedades: los detalles conservan el mínimo del
  contrato a 1024, 1280 y 1600` verifica los tres mínimos de la tabla (80 / 120 /
  160 px) con el panel abierto y una selección.
- El reparto exacto se ajusta con `flex`, `min-block-size` y `max-block-size` en
  `map-editor.css`; los mínimos, máximos y porcentajes de la tabla son el
  contrato.

### 2.4 Ventana y contenido largo

- A 1024, 1280 y 1600 px, rail expandido y plegado:
  `document.documentElement.scrollWidth <= window.innerWidth`.
- El único scroll horizontal permitido sigue siendo el lienzo (paneo) y un
  `<input>` con un número más ancho que su caja (scroll interno del campo).
- La barra de estado crece a dos líneas con la medida y el guardado; la fila de
  ayuda puede llegar a tres líneas. La página gana scroll **vertical**.
- Los nombres de capa, etiquetas y elementos no se truncan con puntos
  suspensivos: envuelven (`overflow-wrap:anywhere`, `min-width:0`).

---

## 3. Banda de instrumentos: grupo «Cartografía»

### 3.1 Controles

| # | Grupo | Control | Nombre accesible | Atajo | Tipo | Habilitado cuando |
|---:|---|---|---|---|---|---|
| 16 | Cartografía | Regla | «Medir» | `M` | Conmutador (`aria-pressed`) | Motor listo y al menos una capa visible |
| 17 | Cartografía | Brújula | «Cartografía» | — | `Menu` (`aria-haspopup="menu"`) | Motor listo |

- Orden visual: `[dibujo] | [historial] | [documento] | [vista] | [cartografía] | [paneles]`.
  El grupo se separa con el mismo filete de 1 px y lleva `role="group"` con
  `aria-label="Cartografía"`.
- **Medir** usa `aria-pressed` y el estilo de herramienta activa de #154
  (`--selection` + filete inferior `--accent`). Es excluyente con las seis
  herramientas de dibujo: al activarlo, el borrador existente se confirma o
  cancela con la regla de #154 §4.1. Al desactivarlo se vuelve a «Seleccionar».
- Los mandos deshabilitados no reciben foco. Su motivo nunca es un tooltip:
  el aviso de la capa activa y la ayuda visible lo explican.
- El menú no muestra texto en la banda; su disparador es un icono de 20 px con
  tooltip «Cartografía» y nombre accesible «Cartografía».

### 3.2 Menú «Cartografía»

`Menu` existente con `checkable`, `triggerContent` (icono de brújula) y
`triggerTooltip`. Los ítems marcables usan `role="menuitemcheckbox"` y
`aria-checked`; el último ítem es una acción normal.

| Ítem | Rol | Valor por defecto | Persistencia | Efecto |
|---|---|---|---|---|
| «Mostrar etiquetas» | `menuitemcheckbox` | Marcado | **Sesión** (no documento, no historial) | Muestra u oculta **todas** las etiquetas del lienzo. No borra ninguna. |
| «Escala gráfica» | `menuitemcheckbox` | Desmarcado | Sesión | Placa de escala abajo a la izquierda. |
| «Leyenda» | `menuitemcheckbox` | Desmarcado | Sesión | Placa de leyenda arriba a la derecha. |
| «Ajuste» | `menuitemcheckbox` | **Marcado** | Sesión | Activa snap y guías al dibujar y editar vértices (no al arrastrar la forma completa). |
| «Fondo del mapa…» | `menuitem` | — | — | Abre el diálogo de fondo raster (§7). |

- Al abrir el menú, el foco va al primer ítem; al cerrarlo con `Esc`, vuelve al
  disparador (patrón del componente). Tras elegir un ítem, el foco vuelve al
  disparador.
- **Anuncios** (region viva, `polite`): «Etiquetas visibles.» / «Etiquetas
  ocultas.»; «Escala visible.» / «Escala oculta.»; «Leyenda visible.» /
  «Leyenda oculta.»; «Ajuste activado.» / «Ajuste desactivado.».
- El estado de los toggles de sesión **no se guarda**: al reabrir el mapa,
  etiquetas visibles, ajuste activo, escala y leyenda ocultas. El manual lo dice.

### 3.3 Herramienta «Medir»

- `data-tool="measure"` y `data-active-tool="measure"` (el resto de herramientas
  conservan sus valores de #154).
- Cursor `crosshair`; clic añade vértice; doble clic o `Intro` termina; `Esc`
  cancela. El arrastre izquierdo **panea** (como punto/línea/polígono).
- Activar Medir no cambia la selección ni el elemento primario; el clic de
  medida no selecciona features.
- Al cambiar de herramienta, de capa activa o al abrir un diálogo, la medida se
  descarta (no hay borrador persistente). No crea pasos de historial, no se
  guarda y no se exporta.
- Discapacidad: si no hay capas visibles, el control está deshabilitado y el
  aviso de capa activa/la ayuda explican el motivo (misma regla que #154).

---

## 4. Etiquetas

### 4.1 Modelo visible (documento v3, ADR 0036)

Cada feature puede llevar **una** etiqueta opcional:

| Campo | Tipo | Rango | Notas |
|---|---|---|---|
| `text` | texto | 1–200 caracteres | Normalizado: sin controles, sin saltos de línea (se convierten en espacios), sin HTML. Se escapa al pintar y al exportar. |
| `size` | número | 8–48 | Píxeles **de pantalla**; no cambia con el zoom. Entero. |
| `color` | rol cerrado o `null` | `ink`/`moss`/`ochre`/`prussian`/`danger` o `null` | `null` = `ink` (`--fg`). Sin hex. |
| `halo` | booleano | — | `true` = halo reforzado; `false` = halo fino. **Nunca hay etiqueta sin halo** (§4.5). |

- **Máximo 500 etiquetas por documento.** Al llegar al límite, el campo de
  texto se deshabilita en los elementos sin etiqueta con la ayuda «Este mapa ya
  tiene el máximo de 500 etiquetas.»; los que ya la tienen se pueden editar y
  quitar.
- La etiqueta vive en la feature, no en la capa ni en un array aparte: borrar o
  duplicar la feature se lleva la etiqueta consigo y no hay huérfanos.
- **No se usa `properties`** (datos de usuario, round-trip GeoJSON) ni glifos
  remotos (`symbol` de MapLibre). El layout es puro (§4.3).

### 4.2 Dónde se edita

- En **Propiedades → detalles**, subsección «Etiqueta», **solo cuando hay
  exactamente un elemento primario seleccionado** y su capa no está bloqueada.
- Sin selección: no se muestra la subsección; el vacío y la lista bastan. No se
  edita «la etiqueta de la capa».
- Con selección múltiple: los controles editan **el elemento principal** y el
  encabezado de la subsección lo dice («Etiqueta del elemento principal»); los
  secundarios no se rotulan en lote (§5.6).
- Capa bloqueada: los campos se muestran en modo lectura (texto, tamaño,
  color y halo como valores) y un aviso remite a «Desbloquear la capa».

Anatomía:

```text
section.wc-map-editor__label
├─ h4 «Etiqueta» + Badge «Con etiqueta» (si existe)
├─ TextAreaField «Texto de la etiqueta» (rows=2, maxLength=200)
│  hint: «Hasta 200 caracteres. Se muestra en una sola línea; si es muy larga, puede recortarse en el encuadre.»
│  error: «Escribe un texto para la etiqueta.» (solo si se intenta aplicar vacío)
├─ div.wc-map-editor__label-preview   (placa --surface-raised, aria-hidden)
│  └─ span con el texto, el color y el halo resueltos
├─ input[type=range] «Tamaño»  8–48, paso 1, valor «18 px»
├─ SelectField «Color»         «Automático (tinta)», «Musgo», «Ocre», «Pizarra», «Peligro»
├─ Checkbox «Halo reforzado»  hint: «Un halo fino mantiene la legibilidad; el reforzado separa mejor la etiqueta del fondo.»
└─ Button ghost danger «Quitar etiqueta»   (solo si existe)
```

- **Confirmación e historial:** el texto se confirma al salir del campo
  (`blur`) o con `Ctrl+Intro` (un `Intro` suelto en el área de texto añade
  salto y se normaliza a espacio); los cambios consecutivos del mismo campo en
  600 ms se agrupan en **un paso**. `Esc` revierte al valor con el que se
  entró al campo y no crea paso. Tamaño, color y halo son cambios discretos: un
  paso cada uno (el slider de tamaño agrupa como en #154 §5.5).
- **Quitar etiqueta** borra la etiqueta del elemento y es un paso de historial.
  Si el campo de texto tiene contenido y se pulsa «Quitar etiqueta», se quita
  directamente (deshacer disponible) sin diálogo.
- **Anuncios:** «Etiqueta añadida.» al pasar de sin etiqueta a con etiqueta;
  «Etiqueta quitada.» al quitarla. Las ediciones no se anuncian (la barra de
  guardado ya cambia a «Cambios sin guardar»).
- La vista previa es decorativa (`aria-hidden="true"`): el valor se comunica por
  el campo y el selector, no por el color de la muestra.

### 4.3 Render en el lienzo y en el export

- **Superficie:** `<svg class="wc-map-editor__labels">` absoluta sobre el
  lienzo, `pointer-events:none`, `aria-hidden="true"`, dentro del marco
  (`overflow:hidden`). No captura clics ni foco.
- **Ancla:** punto → 10 px por encima del punto, centrada; línea → punto medio
  del recorrido, 8 px por encima; polígono → centroide del anillo exterior
  (evenodd no cambia el centroide). La etiqueta se ancla al **elemento**, no al
  encuadre.
- **Una sola línea.** No hay ajuste de línea, rotación ni colisión. El texto se
  normaliza (sin tabs ni saltos) y se pinta con `textContent`/`createElementNS`.
  **Sin `innerHTML`.**
- **Tipografía:** `--font-ui`, peso 500, `letter-spacing: .01em`, sin cursiva.
  Se elige Inter y no Fraunces por legibilidad a 8 px y por una rasterización
  determinista en PNG. No hay control de fuente.
- **Tamaño:** los px del modelo son px de pantalla; el texto no escala con el
  zoom (a zoom alto se ve igual de grande). En el export se usa el mismo tamaño
  en px del viewport exportado.
- **Color y halo:** texto en el rol resuelto; halo `--surface-raised` con
  `paint-order: stroke fill` (el trazo detrás del relleno). Grosor:
  - halo fino (`halo:false`): `max(1, round(size × 0.08))` px;
  - halo reforzado (`halo:true`): `max(2, round(size × 0.22))` px.

  El halo es **opaco** (sin alfa) para que la pareja texto/halo sea la que se
  verifica. Las cinco parejas cumplen AA en ambos temas (§11.2).
- **Visibilidad:** el toggle de sesión «Mostrar etiquetas» oculta todo el SVG
  sin tocar el documento. Una etiqueta vacía no se pinta. Una etiqueta de una
  capa oculta no se pinta.
- **Recorte:** si el ancla queda fuera del encuadre, la etiqueta no se pinta. Si
  el texto es más ancho que el lienzo, se recorta en el marco (no se reduce ni
  se parte); el texto completo está en Propiedades y en la lista. El campo lo
  advierte (§12). Es un límite declarado.
- **Rendimiento:** las posiciones se recalculan en `requestAnimationFrame`
  durante `move`/`zoom`; solo se pintan las etiquetas cuyo ancla está dentro del
  viewport. Sin transiciones ni animaciones. **Garantía medida (2026-11-30):**
  2.000 elementos con 500 etiquetas y 1 raster → **p95 16,9 ms, 60,57 fps y 0
  long tasks** en caliente con tres pasadas; el p95 absoluto queda 0,23 ms por
  encima de 16,67 por la cuantización de `requestAnimationFrame` y se acepta. La
  garantía sigue en **2.000**; no se rebaja a 1.000.
- **Miniatura (límite aceptado):** la captura del mapa para la lista es la del
  lienzo de #154 y **no incluye etiquetas, escala, leyenda ni raster**. La
  composición cartográfica completa existe solo en la exportación SVG/PNG.
- **Tema:** las variables se resuelven en el momento del render; cambiar de tema
  repinta las etiquetas sin recrear el mapa. En el export se resuelven al
  exportar (misma foto que el tema activo, como #154).

### 4.4 Roles de color de etiqueta (`MAP_LABEL_COLOR_ROLES`)

| Rol | Etiqueta de UI | Token | Claro sobre `--surface-raised` | Oscuro sobre `--surface-raised` | Mínimo |
|---|---|---|---:|---:|---:|
| `ink` (por defecto, `null`) | Automático (tinta) | `--fg` | **15,19:1** | **13,82:1** | 4,5:1 |
| `moss` | Musgo | `--accent` | **7,78:1** | **6,74:1** | 4,5:1 |
| `ochre` | Ocre | `--entity-ochre` | **4,83:1** | **8,24:1** | 4,5:1 |
| `prussian` | Pizarra | `--entity-prussian` | **6,09:1** | **8,16:1** | 4,5:1 |
| `danger` | Peligro | `--danger` | **6,68:1** | **7,51:1** | 4,5:1 |

- Son **roles cerrados**; no hay hex, ni selector de color libre, ni color por
  etiqueta. El nombre del rol se muestra en texto (no solo la muestra).
- `ochre` es la pareja más justa (4,83:1 en Claro): cualquier cambio de paleta
  debe volver a medirla y actualizar `design-tokens.test.ts`.
- No hace falta un token nuevo: todas las parejas salen de roles existentes.
  Los alias locales están en §11.1.
- **Alcance de la medición:** la pareja texto/halo es la que se verifica en
  `design-tokens.test.ts`. El relleno del glifo queda sobre el mapa y el halo
  actúa como separación (técnica cartográfica); por eso la comprobación visual
  sobre raster y sobre los cuatro rellenos de capa es **obligatoria** además del
  ratio, y el halo reforzado es el valor por defecto.

### 4.5 Halo: por qué no se puede desactivar del todo

Un texto sobre un fondo arbitrario no puede garantizar 4,5:1 por sí mismo. El
control «Halo reforzado» elige entre **fino** y **reforzado**, pero nunca entre
halo y nada: el halo fino es el mínimo de accesibilidad. La ayuda lo explica y
la vista previa muestra el resultado. Así se cumple AGENTS.md §5 (nada
invisible ni con contraste insuficiente) sin quitar una opción del modelo.

**Correspondencia con el modelo:** el ADR 0036 fija `halo` como booleano y no
define el caso `false`; este contrato lo resuelve como **fino (false) /
reforzado (true)**. No existe un estado «sin halo» en la interfaz ni en el
render. Un documento que llegue con `halo: false` se pinta con el halo fino.

### 4.6 Estados de la etiqueta

| Estado | Lienzo | Propiedades | Anuncio |
|---|---|---|---|
| Sin etiqueta | Nada | Campo vacío + ayuda + «Quitar» oculto | — |
| Con etiqueta | Texto con halo | Texto, vista previa, tamaño, color, halo, «Quitar etiqueta» | «Etiqueta añadida.» al crearla |
| Etiquetas ocultas (sesión) | Sin etiquetas | Aviso «Las etiquetas están ocultas en el lienzo.» + acción «Mostrar etiquetas» | «Etiquetas ocultas.» |
| Capa bloqueada | Se pinta (si visible) | Campos en lectura + «Desbloquear la capa» | — |
| Capa oculta | No se pinta | Aviso de capa oculta (§5.3 de #154) | — |
| Límite de 500 | Las existentes siguen | Campo deshabilitado en elementos sin etiqueta | — |
| Texto inválido (vacío al aplicar) | — | Error de campo «Escribe un texto para la etiqueta.»; no se guarda | — |

- La etiqueta de un elemento seleccionado **se sigue pintando** mientras se
  edita (permite ver el tamaño y el color); el contorno de selección puede
  quedar parcialmente tapado por el halo, nunca al revés.
- Al borrar la feature se borra su etiqueta; deshacer la restaura.

---

## 5. Ajuste, alineación y multiselección

### 5.1 Ajuste (snap)

- Activo por defecto (sesión). Tolerancia **8 px** de pantalla.
- Objetivos, por prioridad: **vértice > borde de segmento > feature** (bbox
  proyectado); se excluye la feature activa y las capas ocultas.
- Se aplica **al dibujar y al editar vértices**; el resultado se escribe en el
  documento al confirmar (no hay post-proceso en el commit). **No se aplica al
  arrastrar una feature completa** (limitación aceptada, §16): con una selección
  y «Seleccionar», el arrastre mueve la forma sin pegar sus vértices.
- El ajuste **no cambia las coordenadas guardadas más allá del punto ajustado**:
  el vértice se pega al objetivo, no se «redondea» una geometría entera.
- Desactivado: no hay indicador ni guías; el dibujo es libre.

### 5.2 Señal visual (discreta)

| Elemento | Forma y medida | Tokens | Notas |
|---|---|---|---|
| Indicador de ajuste | Rombo de 7×7 px, relleno `--focus`, anillo de 2 px `--surface-raised` | `--focus`, `--surface-raised` | Aparece en el punto ajustado; se retira al soltar. `aria-hidden`. |
| Guía de alineación | Línea de 1 px `--focus` con halo de 2 px `--surface-raised` | `--focus`, `--surface-raised` | **Máximo 2** (una horizontal y una vertical), **≤ 200 px** desde el punto móvil al objetivo. Nunca cruza todo el lienzo. |
| Guía de ángulo | Línea corta discontinua (`4 3`) en `--focus` + halo | `--focus`, `--surface-raised` | Solo al dibujar líneas, cuando el segmento se alinea a 0/90/180/270°. |

- Sin animación, sin pulso y sin opacidades: aparecen y desaparecen de golpe.
  `prefers-reduced-motion` no cambia nada porque no hay movimiento propio.
- **No es el único indicador:** el ajuste también cambia la posición real del
  vértice y la barra de estado/guardado refleja el cambio. No se anuncia cada
  snapping (sería ruido); se explica en la ayuda y en «Atajos».
- **Cobertura de las guías (límite aceptado):** el indicador de ajuste cubre
  dibujo y vértices, pero las guías de alineación **no están garantizadas en
  todos los gestos** (por ejemplo, según la herramienta o el punto de agarre).
  Son una ayuda visual, no un requisito para colocar la geometría; la posición
  ajustada se guarda igual y el E2E de ajuste comprueba la geometría, no la guía.
- Contraste: el indicador y las guías llevan halo `--surface-raised`; la pareja
  `--focus`/`--surface-raised` es 7,78:1 (Claro) y 8,34:1 (Oscuro), muy por
  encima de 3:1, incluso sobre raster o rellenos de capa.

### 5.3 Multiselección

- **Gestos:**
  - Clic sin modificador: selecciona una feature y vacía la multiselección.
  - `Shift` + clic: añade o quita la feature de la selección; si se añade, pasa
    a ser **primaria**.
  - `Shift` + arrastrar en el lienzo: **marquesina**; selecciona las features
    de la capa activa cuyo **bbox proyectado** interseca el rectángulo. La
    marquesina suspende el arrastre de features. Es una aproximación declarada
    (una forma cóncava grande puede incluir elementos que no están dentro).
  - `Esc` con multiselección: deselecciona todo. Clic en vacío sin `Shift`:
    deselecciona todo.
- **Restricción de capa:** la multiselección es **de una sola capa** (la capa
  activa). `Shift` + clic sobre un elemento de otra capa cambia la capa activa y
  reinicia la selección con ese elemento; se anuncia «Selección reiniciada: capa
  «X».». Evita lotes ambiguos y mantiene una primaria editable coherente.
- **Primaria y secundarias:** la última añadida es la primaria. Solo la primaria
  se carga en Terra Draw (handles, vértices, coordenadas, etiqueta). Las
  secundarias se pintan en la fuente de selección, sin asas.
- **Visual:**
  - Primaria: contorno doble de #154 (halo 3 px `--surface-raised` + línea
    1,5 px `--focus`) y asas si la capa no está bloqueada.
  - Secundarias: contorno discontinuo (`stroke-dasharray: 5 3`) de 1,5 px
    `--focus` con halo de 3 px `--surface-raised`, sin asas.
  - Marquesina: rectángulo de 1 px `--focus` discontinuo, halo de 1 px
    `--surface-raised` y relleno `color-mix(in srgb, var(--focus) 10%, transparent)`.
    `aria-hidden`, sin animación.
- **Mover en lote:** arrastrar la primaria mueve **toda la selección** con el
  mismo delta geográfico; un paso de historial al soltar. Con más de una
  selección **no se muestran asas** y los vértices no se editan (el panel lo
  explica).
- **Duplicar y borrar en lote:** botones y `Supr` actúan sobre toda la selección
  en un único paso. La copia duplicada se selecciona (multiselección nueva) y se
  anuncia «3 elementos duplicados.». Si la capa está bloqueada, nada se edita.
- **Nudge en lote:** flechas mueven toda la selección 1 px (10 con `Shift`); se
  agrupa en un paso por ráfaga (§9.1).
- La selección múltiple **no se persiste**: es estado de sesión.

### 5.4 Accesibilidad de la multiselección

- La lista de elementos es `aria-multiselectable="true"`; `Shift+Espacio` sobre
  la fila activa añade o quita; `Espacio`/`Intro` selecciona solo esa fila (y
  vacía el resto). El estado se anuncia una sola vez por acción.
- El panel de detalles muestra «3 elementos seleccionados» y «Elemento
  principal: Polígono 7»; no se depende del color del contorno.
- Al cambiar la selección desde el mapa no se mueve el foco (regla de #154); al
  cambiar desde la lista, el foco se queda en la lista.
- Si la capa activa cambia con multiselección activa, la selección se vacía y se
  anuncia «Ningún elemento seleccionado.» (una sola vez).

---

## 6. Medida, escala y leyenda

### 6.1 Medida

- **Herramienta efímera** (no documento, no historial, no export).
- **Distancia:** clics añaden vértices; se dibuja una polilínea discontinua
  (`--focus`, 1,5 px, halo 3 px `--surface-raised`) y un segmento elástico hasta
  el puntero. El valor se lee en la barra de estado.
- **Área:** a partir del tercer clic se dibuja el polígono cerrado
  (relleno `color-mix` 12 % `--focus`, borde discontinuo y halo) y se muestra la
  superficie de la forma cerrada; `Intro`/doble clic termina.
- **Fin y cancelación:** `Intro` o doble clic termina y deja la lectura visible
  mientras la herramienta siga activa; `Esc` borra la medida y vuelve al estado
  anterior. Cambiar de herramienta, capa o abrir un diálogo la borra.
- **Lectura en la barra de estado** (nunca sobre el mapa): sustituye al segmento
  de herramienta:
  - `Medir · Distancia: 12,4 km`
  - `Medir · Área: 3,25 ha`
  - En curso: `Medir · 4 puntos · 12,4 km`.
- **Unidades** (con `Intl`, separador y agrupación del idioma):

  | Magnitud | Rango | Unidad | Decimales | Ejemplo |
  |---|---|---|---:|---|
  | Distancia | < 100 m | m | 1 | «42,7 m» |
  | Distancia | 100 m – 999,99 m | m | 0 | «640 m» |
  | Distancia | 1 km – 99,99 km | km | 0–2 | «12,4 km» |
  | Distancia | ≥ 100 km | km | 0–1 | «1.240,5 km» |
  | Área | < 10.000 m² | m² | 0 | «8.400 m²» |
  | Área | 1 ha – 99,99 ha | ha | 0–2 | «3,25 ha» |
  | Área | ≥ 1 km² | km² | 0–2 | «1,2 km²» |

  El redondeo elimina ceros sobrantes (nunca «12,40 km»). Los umbrales y las
  unidades se documentan en el manual para que la cifra sea reproducible.
- **Anuncios:** solo al terminar: «Medida terminada: 12,4 km.» / «Área
  terminada: 3,25 ha.»; «Medida borrada.» al cancelar; «Un área necesita al
  menos tres puntos.» si se termina antes. No se anuncia cada clic.
- **Precisión:** fórmula esférica (haversine y área esférica con anillos); en
  polígonos auto-intersectados el área es aproximada y el manual lo advierte.
- **Accesibilidad:** la medida no es un dato del documento y no aparece en la
  lista; su equivalente textual es la lectura de la barra de estado (que no es
  una región viva hasta que termina, para no anunciar cada píxel).

### 6.2 Escala gráfica

- **Cuándo:** toggle de sesión; apagada por defecto en el editor, **marcada por
  defecto** en el diálogo de exportación para SVG/PNG.
- **Aspecto:** placa opaca `--surface-raised` con borde de 1 px
  `--border-strong`, radio `--radius-sm`, relleno 8 px, sombra `--shadow-1`,
  abajo a la izquierda con 12 px de margen. Dentro: barra de 1 px `--fg` con dos
  topes verticales de 6 px y el texto en mono `--text-xs` `--fg`.
- **Cálculo:** metros por píxel en la latitud del centro del viewport; pasos
  1-2-5; la barra mide entre **64 y 144 px** (objetivo 96). Ejemplo «20 km».
- **Tamaño a 1024:** máx. 144 px de ancho + 24 px de márgenes; cabe en cualquier
  lienzo ≥ 320 px.
- **Accesible:** la placa es `role="img"` con `aria-label` «Escala gráfica:
  20 km»; los topes y la barra son `aria-hidden`. Se recalcula al hacer zoom sin
  anunciarlo (no es una región viva).
- **Export:** se dibuja en la esquina inferior izquierda con las mismas
  proporciones y los colores resueltos del tema; en PNG se rasteriza desde el
  mismo SVG.

### 6.3 Leyenda

- **Cuándo:** toggle de sesión; apagada por defecto en el editor, marcada por
  defecto en el export para SVG/PNG.
- **Aspecto:** placa opaca `--surface-raised`, borde `--border-strong`, arriba a
  la derecha, **máx. 12 rem de ancho y 45 % del alto**. Título «Leyenda» (UI
  12 px, `--muted`) y una fila por **capa visible con al menos un elemento**, en
  el mismo orden que la lista de capas (frente primero).
- **Fila:** muestra de 10×10 (relleno/borde efectivos, `outline:1px solid
  var(--border-strong)`, decorativa) + **nombre** + **rol en texto** + recuento:
  «Regiones · Musgo · 12 elementos». El rol en palabras evita depender del
  color. Los nombres envuelven (`overflow-wrap:anywhere`); no hay ellipsis.
- **Tope del overlay:** 6 filas visibles; si hay más, una fila final «y 3 capas
  más» (texto explícito, no puntos suspensivos) y la lista completa sigue
  disponible en el panel de capas. El overlay no se desplaza (no captura
  puntero).
- **Accesible:** `role="group"` con `aria-labelledby` del título; es texto
  estático, no `aria-live`. La muestra es decorativa; el nombre y el rol son
  texto.
- **Export:** la leyenda incluye **todas las capas visibles con al menos un
  elemento**, sin tope, en una o dos columnas si hay más de 8, con los colores
  resueltos del tema. No se trunca ni se abrevia.
- **Vacío:** sin capas visibles con elementos, la leyenda no se pinta en el
  lienzo y el menú puede seguir marcado (se explica con «No hay capas visibles
  con elementos.» en el export). No se muestra una placa vacía.

### 6.4 Estados y persistencia

| Elemento | Persistencia | Historial | Export por defecto |
|---|---|---|---|
| Medida | Ninguna (efímera) | No | No se exporta |
| Escala | Sesión (off) | No | Marcada en SVG/PNG |
| Leyenda | Sesión (off) | No | Marcada en SVG/PNG |
| Etiquetas visibles | Sesión (on) | No | Casilla propia (marcada si hay etiquetas) |
| Ajuste | Sesión (on) | No | — |

---

## 7. Fondo raster

### 7.1 Entrada y diálogo

- Se abre desde **Cartografía → «Fondo del mapa…»**. Diálogo `Dialog` de 36 rem
  con scroll interno, como el resto.
- La imagen es un **asset local del mundo** (`kind: map`), importado con el
  diálogo nativo; se guarda con el mundo y viaja en la transferencia. **No hay
  teselas ni red.** El diálogo lo dice en el lead.
- La referencia vive en el estilo v3: `{assetId, bounds, opacity}`. El usuario
  nunca ve el `assetId` ni una ruta.

```text
Dialog «Fondo del mapa»
├─ p lead «Coloca una imagen de este equipo…»
├─ [estado sin fondo]
│  ├─ h4 «Sin fondo»
│  ├─ p «Elige una imagen y ajusta sus límites…»
│  └─ Button secondary «Elegir imagen…»
├─ [estado con fondo]
│  ├─ div.wc-map-editor__background-preview  (img 16:9, alt «Vista previa del fondo actual»)
│  ├─ Button ghost «Reemplazar imagen…»
│  ├─ input[type=range] «Opacidad» 0–100, paso 5, valor «60 %»
│  ├─ fieldset «Límites del fondo»
│  │  ├─ TextField «Oeste»  TextField «Sur»
│  │  ├─ TextField «Este»   TextField «Norte»
│  │  └─ Button ghost «Usar la vista actual» + hint
├─ [mensajes: error de imagen, límites inválidos, asset ausente, carga]
└─ acciones: «Quitar fondo» (danger, si hay fondo) / «Cerrar»
   (`components.dialog.close`; «Elegir imagen…» en el vacío)
```

- **Modelo de aplicación (implementación aceptada, 2026-11-30):** no hay un
  paso de confirmación ni una acción de guardado. La **opacidad y los límites
  se aplican en el momento** del cambio (la opacidad al mover el slider y los
  límites al salir del campo/`Intro`) y se autoguardan con el estilo; «Cerrar»
  (o `Esc`) solo cierra el diálogo y **no revierte** lo aplicado. No hay
  confirmación para aplicar el fondo. El historial de #154 cubre el documento,
  **no el estilo**: los cambios del fondo no se deshacen con `Ctrl+Z` (límite
  aceptado, §16.1).
- **Límites:** cuatro campos lon/lat con 7 decimales sin agrupación; validación:
  −180 ≤ oeste < este ≤ 180; −90 ≤ sur < norte ≤ 90; no se admite cruzar el
  antimeridiano. Un valor inválido no se aplica y el campo muestra el error; el
  mapa conserva el último valor válido.
- **«Usar la vista actual»** rellena los cuatro campos con los límites del
  encuadre que había al abrir el diálogo (el mapa no se mueve tras un modal) y
  **se aplica al instante**.
- **Opacidad:** 0–100 %; **0 % oculta el fondo sin quitarlo**. Valor visible en
  mono y `aria-valuetext`. No hay checkbox de visibilidad aparte: la opacidad es
  el control de visibilidad (el manual lo explica).
- **Quitar fondo:** botón danger que abre un diálogo de confirmación («El mapa
  se mostrará sin fondo.»). Es el único paso del fondo con confirmación; al
  confirmar se quita la referencia y se autoguarda. La copia actual que promete
  «deshacerlo con Ctrl+Z» debe corregirse: el estilo no está en el historial.
- **Reemplazar imagen:** importa la nueva imagen y sustituye el `assetId` en el
  momento (aplicación inmediata). La anterior deja de estar referenciada; la
  purga de assets la eliminará. El diálogo avisa: «Al reemplazar la imagen, la
  anterior dejará de usarse en este mapa.» El reemplazo no se deshace.
- **«Elegir imagen…»** importa el asset y aplica el fondo al instante con los
  límites de la vista y la opacidad por defecto; cancelar el selector nativo no
  cambia nada.
- Ambas operaciones de archivo respetan el patrón de #154: cancelar el diálogo
  nativo no es error; los errores se muestran sin rutas.

### 7.2 Estados

| Estado | Superficie | Lienzo | Diálogo | Acciones |
|---|---|---|---|---|
| Sin fondo | `data-background="none"` | Nada | Vacío con «Elegir imagen…» | Elegir |
| Importando | `data-background="loading"` | Nada (o el anterior si reemplaza) | Indicador de carga, campos y `Esc` bloqueados (`dismissible=false`) | — |
| Listo | `data-background="ready"` | Raster con su opacidad, bajo los vectores | Vista previa, opacidad, límites | Reemplazar / Quitar / Cerrar |
| Asset ausente | `data-background="missing"` | Sin raster; el resto del mapa intacto | Aviso «El fondo de este mapa ya no está disponible…» | «Elegir otra imagen…», «Quitar referencia» |
| Error de lectura/render | `data-background="error"` | Sin raster; el mapa sigue usable | Error legible | «Volver a intentarlo» |
| Opacidad 0 | `data-background="ready"` + `data-background-visible="false"` | Oculto sin quitarlo | Valor «0 %» y ayuda | Subir opacidad |
| Capa raster fuera del encuadre | `ready` | No se ve | Sin aviso (es normal al mover) | — |

- El aviso de **asset ausente** vive en la barra de estado (prioridad: conflicto
  > capa activa oculta/bloqueada > fondo ausente > herramienta), con fondo
  `--warning-surface`, borde `--warning` y acción «Revisar el fondo». No es una
  placa modal: el mapa sigue editable.
- El error de render no invalida el documento ni el resto de capas; se puede
  reintentar o seguir editando.

### 7.3 Render y georreferenciación

- El raster se inserta **debajo de todas las capas vectoriales** para no tapar
  la geometría; `raster-opacity` = la opacidad del estilo. El zoom/pan lo mueve
  con el mapa.
- La imagen se re-codifica a WebP al importar (main) y se lee por el canal
  acotado; el renderer usa una Blob URL temporal, revocada al cerrar.
- Los límites se aplican como cuatro esquinas geográficas (oeste, sur, este,
  norte); la imagen se estira entre ellos. Sin rotación.
- **Sin promesa de tiles ni estilos remotos:** no hay selector de proveedor ni
  URL; solo «Elegir imagen…».

### 7.4 Export

- El raster se incluye **si existe y su opacidad es > 0**, debajo de los
  vectores.
- **SVG:** `<image href="data:image/webp;base64,…">` si el base64 no supera
  **1,5 MiB**; si lo supera, se omite y se avisa (pre-export y en el resultado).
- **PNG:** siempre se incluye (la captura compone el raster).
- Si el fondo está ausente o a 0 %, el export lo dice en el diálogo y no falla.

---

## 8. Panel derecho y propiedades

### 8.1 Reparto

- **Capas** sigue arriba y siempre visible, con su scroll; mínimo 8,5 rem a
  ≤1120 px y **16,5 rem desde 1121 px con ≥760 px de alto** (tres filas con la
  nota).
- **Propiedades** (DisclosureSection, abierta, `flex: 0 1 auto`) crece hasta el
  50/55/60 % de §2.3. Su cabecera no se desplaza; el cuerpo no se desplaza como
  bloque: se divide en la **lista** (máx. 4,5/6/8 rem) y los **detalles**
  (mín. 5/7,5/10 rem), cada uno con su scroll. El panel tiene scroll vertical de
  seguridad.
- A 240 px todo va en una columna; el estilo de capa y la etiqueta no usan
  rejillas de dos columnas que obliguen a comprimir campos.
- **240 / 280 / 320 px:** a 240, campos apilados, vista previa de etiqueta a
  ancho completo y sin controles en dos columnas; a 280, se mantiene la columna
  única y la vista previa gana altura; a 320, el valor de los sliders sigue a la
  derecha y el selector de color conserva el ancho completo. Los campos de
  coordenadas se apilan en los tres anchos para no cortar 7 decimales.
- Ningún ancho del panel provoca scroll horizontal de página; el scroll es
  vertical dentro de la lista, de los detalles o del panel.
- A ≥1280 la lista muestra al menos 3 filas y los detalles conservan 120 px con
  scroll propio; a 1600, 4 filas y 160 px. El E2E de §2.3 verifica los mínimos.

### 8.2 Lista de elementos de la capa activa

```text
section.wc-map-editor__features
├─ h4 «Elementos de la capa»                 (h4 real, sin control)
├─ p.wc-map-editor__features-summary          (mono, 12 px, --muted)
│  «Mostrando 1–20 de 128» | «12 elementos» | «Sin elementos»
├─ ul[role=listbox][aria-multiselectable=true]
│  aria-label «Elementos de «Caminos»»
│  aria-activedescendant=id de la fila activa (si hay)
│  └─ li[role=option][id][aria-selected][aria-setsize][aria-posinset]
│     [data-feature-id]
│     ├─ icono de tipo (12 px, aria-hidden)
│     ├─ nombre visible: etiqueta si existe; si no, «Punto 12»
│     └─ icono de etiqueta si tiene (aria-hidden; el nombre accesible
│        incluye «, con etiqueta»)
└─ p.wc-map-editor__features-hint              (solo con foco en la lista)
   «Flechas para recorrer. Intro o Espacio para seleccionar.»
```

- **Orden:** el del array del documento (estable). La lista no reordena por
  selección ni por tipo.
- **Nombre visible y accesible:** si hay etiqueta, el texto visible es la
  etiqueta; el nombre accesible es «Punto 12, «Cabo Norte», con etiqueta». Sin
  etiqueta, «Punto 12». El índice es el ordinal del documento dentro de la capa.
- **Resumen:** con 20 elementos o menos, «12 elementos»; con más, «Mostrando
  1–20 de 128»; vacío, «Sin elementos». No es una región viva.
- **Ventana de 20 filas:** solo se montan 20 opciones alrededor de la activa;
  `aria-setsize` = total de la capa y `aria-posinset` = posición real. El
  resumen no es una región viva.
- **Teclado:** `↑`/`↓` mueven la activa (no cambian la selección), `Inicio`/`Fin`
  y `RePág`/`AvPág` saltan, `Intro`/`Espacio` seleccionan solo esa fila,
  `Shift+Espacio` añade/quita de la multiselección, `Esc` deselecciona todo y
  deja el foco en la lista. El desplazamiento acompaña a la activa.
- **Ratón:** clic selecciona solo; `Shift`+clic añade/quita; doble clic
  selecciona y enfoca el lienzo en el elemento (paneo si hace falta). El clic
  simple no mueve el foco fuera de la lista.
- **Sincronía:** seleccionar en el mapa mueve la activa y la hace visible en la
  lista sin robar el foco. Seleccionar desde la lista actualiza el mapa y anuncia
  una sola vez («Elemento seleccionado: …», clave de #154).
- **Estados:**
  - Capa sin elementos → sin listbox; vacío «Esta capa no tiene elementos.» +
    «Dibuja el primero con una herramienta de dibujo.»
  - Capa oculta → la lista se muestra pero las opciones no se pueden
    seleccionar (`aria-disabled`), con el aviso «La capa activa «X» está
    oculta. Hazla visible para seleccionar sus elementos.» y «Mostrar capa».
  - Capa bloqueada → se puede seleccionar y consultar; el detalle muestra el
    aviso de lectura de #154.
  - Sin capa activa → no hay lista; «Elige una capa para dibujar.».
- **Rendimiento:** la ventana y el `aria-setsize` evitan montar 2.000 opciones;
  el filtrado por capa es O(n) una vez por cambio de documento/capa, no por
  frame.
- **Accesibilidad:** un solo tab stop para la lista; el foco se dibuja en la
  fila activa con el anillo global (no en el `ul`); `scroll-padding` para que no
  se recorte.

### 8.3 Detalles

Orden del bloque con scroll:

1. **Selección** (si hay):
   - `p` «Elemento seleccionado» / «3 elementos seleccionados» / «Ningún
     elemento seleccionado».
   - `dl`: tipo, capa, vértices, coordenadas (si es punto, ahora editables).
   - Aviso de solo lectura si la capa está bloqueada (de #154).
   - **Etiqueta** (§4.2) si hay una primaria editable.
   - **Coordenadas** (solo `Point`).
   - Acciones: «Duplicar» / «Duplicar N elementos», «Borrar elemento» / «Borrar
     N elementos», «Deseleccionar» / «Deseleccionar todo».
   - Con multiselección: «Elemento principal» como subtítulo de los campos de
     etiqueta/coordenadas, y el aviso «Los vértices solo se editan con un
     elemento seleccionado.» (si hay más de uno).
2. **Estilo de la capa** (siempre, también sin selección): los cuatro controles
   de #154, con su confirmación agrupada y su ayuda; ahora vive al final del
   scroll.
3. **Vacío** (sin selección): «Ningún elemento seleccionado» + la descripción de
   #154; debajo, la lista de elementos (arriba) y el estilo (aquí).

**Coordenadas editables (solo `Point`)**

```text
fieldset.wc-map-editor__coordinates
├─ legend «Coordenadas»
├─ p hint «Grados decimales. Intro o salir del campo para aplicar; Esc descarta.»
├─ TextField «Longitud»  (−180…180, 7 decimales, sin agrupación)
├─ TextField «Latitud»   (−90…90, 7 decimales, sin agrupación)
└─ [error de campo] / [aviso de solo lectura si la capa está bloqueada]
```

- Los campos se apilan siempre (también a 320 px) para que un número de 7
  decimales no se corte ni obligue a scroll horizontal.
- **Commit** con `Intro` o al salir del campo; `Esc` revierte al valor con el
  que se entró. Un paso de historial por campo y ráfaga de 600 ms; si la capa
  está bloqueada, `readOnly` y el aviso de #154.
- Validación: finito, en rango y con el separador del idioma (se acepta `.` y la
  coma local). Errores: «Escribe una longitud entre -180 y 180.» / «Escribe una
  latitud entre -90 y 90.» / «Usa un número con decimales.». `aria-invalid` y
  `aria-describedby`.
- La visualización de 6 decimales de #154 **pasa a 7** en estas filas (edición
  con precisión); el `title` con 7 ya existía.
- Para líneas y polígonos: «Las coordenadas de líneas y polígonos se editan
  arrastrando sus vértices en el mapa.» (no se ofrecen campos de vértices).
- El nudge actualiza el campo sin anunciar cada pulsación; al pausar 700 ms se
  anuncia una vez (§9.3).

### 8.4 Estados del panel

| Estado | Lista | Detalles |
|---|---|---|
| Cargando | Esqueleto de 3 filas (`aria-hidden`) | Esqueleto |
| Sin capa activa | No hay lista | «Elige una capa para dibujar.» |
| Capa sin elementos | No hay listbox; vacío | Estilo de capa |
| Sin selección | Lista | Vacío + estilo |
| Selección simple | Lista con la fila seleccionada | Datos, etiqueta, coordenadas, acciones, estilo |
| Multiselección | Filas `aria-selected` (primaria marcada) | Datos de la primaria, «N elementos», acciones en lote |
| Capa bloqueada | Lista operable | Datos en lectura + «Desbloquear la capa» |
| Capa oculta | Lista no operable + aviso | Aviso de capa oculta |
| Límite de 500 etiquetas | — | Texto deshabilitado en las que no tienen etiqueta |

---

## 9. Teclado y accesibilidad

### 9.1 Atajos nuevos y modificados

| Contexto | Tecla | Acción |
|---|---|---|
| Editor (fuera de campos y diálogos) | `M` | Activa o desactiva «Medir» |
| Editor | `A` | Activa o desactiva el ajuste (anuncia) |
| Editor con un elemento seleccionado y capa editable | `Supr` | Borra toda la selección (un paso) |
| Editor | `Shift` + clic | Añade/quita de la multiselección |
| Editor, `Shift` + arrastrar | — | Marquesina de selección |
| Lienzo con foco | `[` / `]` | Elemento anterior/siguiente de la capa activa (selecciona y anuncia) |
| Lienzo con foco y selección | `↑`/`↓`/`←`/`→` | Mueve la selección 1 px |
| Lienzo con foco y selección | `Shift` + flechas | Mueve 10 px |
| Lienzo con foco y sin selección | Flechas | Panea (sin cambios) |
| Lienzo con foco, herramienta Punto | `Intro` | Añade un punto en el centro y lo selecciona |
| Lista de elementos | `↑`/`↓`, `Inicio`/`Fin`, `RePág`/`AvPág` | Mueve la fila activa |
| Lista de elementos | `Intro`/`Espacio` | Selecciona solo esa fila |
| Lista de elementos | `Shift+Espacio` | Añade/quita de la multiselección |
| Lista de elementos | `Esc` | Deselecciona todo y mantiene el foco |
| Campos de etiqueta/coordenadas | `Esc` | Revierte el valor de entrada |
| Campos de coordenadas | `Intro` | Aplica |

- Reglas de #154 intactas: se ignoran en `input`, `textarea`, `select`,
  `[contenteditable]` y diálogos; `Ctrl+Z`/`Ctrl+Y` cancelan el borrador; `Esc`
  no navega.
- `[`/`]` no se usan si el foco está en la lista (allí mandan las flechas) ni en
  un campo.
- El nudge con flechas **solo** actúa si hay selección y el foco está en el
  lienzo; si no, panea. El cambio se agrupa en un paso por ráfaga de 600 ms.
- `Shift+Espacio` dentro de un campo de texto no selecciona (la regla de campos
  manda).
- **Placa de vacío con capa de puntos:** además de la primaria «Empezar a
  dibujar» de #154, se ofrece la secundaria **«Añadir un punto en el centro»**,
  que activa la herramienta Punto, añade el punto en el centro del lienzo, lo
  selecciona y enfoca el lienzo. Es el equivalente con ratón del `Intro`.

### 9.2 `aria-keyshortcuts` del lienzo

```text
V P L G R C M A [ ] Control+Z Control+Shift+Z Control+Y Control+S
Delete Escape Enter
```

- «Medir» declara `aria-keyshortcuts="M"`; el ítem «Ajuste» muestra «Ajuste ·
  A» en su etiqueta visible (el menú no necesita `aria-keyshortcuts`). El texto
  visible de la ayuda usa «Ctrl+Mayús+Z» y «Shift», no notación ARIA.
- La ayuda visible se actualiza a: «Flechas: mover la selección o el mapa. M:
  medir. A: ajustar. Esc cancela. Funciona sin conexión.» (dos o tres líneas;
  el resto, en «Atajos»).

### 9.3 Regiones vivas

- Se conservan las dos regiones de #154 (polite y assertive). **No se añade una
  tercera.**
- `polite`: guardado (moderado, 30 s), capas, selección, duplicar/borrar,
  deshacer/rehacer, toggles de Cartografía, etiqueta añadida/quitada, fondo
  añadido/quitado, medida terminada/borrada, «N elementos seleccionados.»,
  «Movido…» tras 700 ms de pausa en el nudge.
- `assertive`: error de guardado definitivo y conflicto (como #154); error de
  lectura del fondo **no** es assertivo (el mapa sigue usable): va al aviso
  visible y al anunciador polite.
- **Nunca por pulsación:** el nudge, el encuadre, el zoom, el ajuste durante el
  arrastre y el cambio de coordenadas no se anuncian en cada evento.
- Los menús no anuncian su estado por sí mismos; el anuncio lo emite el
  editor al aplicar el cambio.

### 9.4 Foco

- **Orden de tabulación** (delta sobre #154 §10.2):
  1. «Volver a los mapas» y mandos de la banda, en el orden de §3.1 (el grupo
     Cartografía va después de Vista y antes de Paneles).
  2. Lienzo (un solo tab stop).
  3. Panel de capas: «Nueva capa» y las filas (ojo → capa → menú → candado).
  4. Cabecera de **Propiedades** (plegable).
  5. **Lista de elementos** (un solo tab stop; las flechas recorren las filas).
  6. **Detalles** en este orden: campos de etiqueta (texto → tamaño → color →
     halo → quitar), coordenadas (longitud → latitud), acciones de la feature y
     **estilo de la capa** (relleno → borde → grosor → opacidad → restablecer).
  7. Ayuda y «Atajos».
- Abrir/cerrar el menú Cartografía: foco al primer ítem / de vuelta al
  disparador. Elegir un ítem cierra y devuelve el foco al disparador.
- Abrir el diálogo de fondo: foco al primer campo útil (o a «Elegir imagen…» en
  el vacío). Al cerrar: foco al disparador del menú; si el menú se destruyó, al
  botón «Cartografía» de la banda.
- La lista de elementos no roba el foco al seleccionar desde el mapa; al
  seleccionar desde la lista, el foco se queda en la lista.
- Al cambiar de capa activa, la lista vuelve al principio y el foco se queda en
  la fila de capa (comportamiento de #154).
- Los scrolls de lista y detalles llevan `tabIndex=0` si no contienen controles
  enfocables (axe `scrollable-region-focusable`) y `scroll-padding` para que el
  anillo no se recorte.

### 9.5 ARIA y semántica

- Lista: `role="listbox"` + `aria-multiselectable` + `aria-activedescendant`;
  opciones `role="option"` con `aria-selected`, `aria-setsize`, `aria-posinset`
  y nombre accesible completo.
- Menú: patrón del componente (`aria-haspopup="menu"`, `role="menu"`,
  `menuitemcheckbox` con `aria-checked`).
- Etiquetas del lienzo: `aria-hidden="true"` (el equivalente textual es la
  lista, el campo y el nombre accesible del elemento).
- Escala: `role="img"` con nombre; leyenda: `role="group"` con título real.
- Formularios: etiqueta visible, ayuda y error asociados; `aria-invalid`;
  `aria-valuetext` en los sliders; `aria-keyshortcuts` en los mandos con atajo.
- No se inventan roles ni se usan `title` como única explicación.
- El estado nunca se comunica solo por color: palabras «Con etiqueta»,
  «Oculta», «Bloqueada», «Elemento principal», «N elementos seleccionados» y el
  rol escrito en la leyenda.

### 9.6 Movimiento reducido

- `prefers-reduced-motion: reduce`: sin transición en el plegado del panel
  (ya), sin fades de escala/leyenda, sin animación en guías, marquesina, medida
  ni etiquetas; zoom/encuadre instantáneos (`animate:false`). No hay animaciones
  nuevas que desactivar: el diseño no usa ninguna.
- Sin parpadeos ni pulsos en el indicador de ajuste.

### 9.7 Limitación declarada: dibujo complejo

- El dibujo de **líneas y polígonos** con el ratón (clic a clic) no tiene
  equivalente completo por teclado: no se puede elegir un vértice arbitrario
  sin puntero. Se cubre el mínimo AA: **seleccionar, inspeccionar, mover,
  editar coordenadas de un punto, añadir un punto en el centro y borrar**.
- La limitación se dice en la ayuda («El dibujo de líneas y polígonos se hace
  con el ratón.»), en «Atajos» y en el manual; no se anuncia como función.
- No hay atajo para quitar el último vértice (Terra Draw 1 no lo expone, #154).

---

## 10. Exportación

### 10.1 Diálogo (extiende el de #154)

```text
Dialog «Exportar el mapa» (36 rem)
├─ p lead «Se exportan las capas visibles. Elige el encuadre y qué incluir.»
├─ RadioGroup «Formato»        GeoJSON · SVG · PNG
├─ RadioGroup «Extensión»      «Encuadre actual» · «Extensión completa»
├─ fieldset «Contenido»
│  ├─ Checkbox «Incluir etiquetas»
│  ├─ Checkbox «Incluir escala gráfica»
│  └─ Checkbox «Incluir leyenda»
├─ p nota de capas ocultas (de #154)
├─ p nota del fondo («El fondo se incluye si está visible…»)
├─ [aviso de raster grande para SVG / fondo ausente / sin etiquetas]
├─ TextField «Nombre del archivo»
└─ acciones: «Cancelar» / «Exportar»
```

- **Extensión:**
  - «Encuadre actual» (por defecto): el viewport que se ve.
  - «Extensión completa»: el encuadre se amplía para incluir **todo el
    contenido de las capas visibles** y los límites del fondo visible, con un
    margen del 8 % (mínimo 16 px). Se mantiene la regla de #154: **las capas
    ocultas no se exportan** y no se ofrece una casilla para incluirlas.
    Ratificado por el usuario el 2026-11-30 (D-155-11); el manual §8.6 lo
    explicará con estas mismas palabras.
- **Casillas por formato:**

  | Opción | GeoJSON | SVG | PNG |
  |---|---|---|---|
  | Extensión | Deshabilitada + ayuda «GeoJSON no usa el encuadre.» | Sí | Sí |
  | Etiquetas | Deshabilitada + ayuda «GeoJSON no incluye etiquetas.» | Sí (marcada si hay) | Sí (marcada si hay) |
  | Escala | Deshabilitada + ayuda «Solo en SVG y PNG.» | Sí | Sí |
  | Leyenda | Deshabilitada + ayuda «Solo en SVG y PNG.» | Sí | Sí |

  Las casillas deshabilitadas no se ocultan: explican la diferencia entre
  formatos. `aria-describedby` apunta a la ayuda.
- **Etiquetas:** la casilla se marca por defecto si el documento tiene alguna
  etiqueta y **es independiente del toggle del lienzo**. Ayuda: «Se incluyen
  aunque estén ocultas en el lienzo.» Si no hay etiquetas, deshabilitada con
  «Este mapa no tiene etiquetas.».
- **Fondo:** no hay casilla. Se incluye si existe y su opacidad es > 0. Nota:
  «El fondo se incluye si está visible; en SVG se omite si es demasiado
  grande.»
- **Nombre y estados:** se conservan los de #154 (nombre saneado, extensión
  automática, `loading`, `Esc` bloqueado, cancelación del diálogo nativo sin
  error, sin rutas).

### 10.2 Composición del SVG y del PNG

- Orden: **raster** (si procede) → capas visibles en su orden → **etiquetas**
  → **escala** → **leyenda**.
- Etiquetas: `<text>` con `textContent` escapado, el mismo anclaje, tamaño y
  color que el lienzo; halo con `stroke` + `paint-order`. Sin HTML, sin fuentes
  remotas, sin `<foreignObject>`.
- Escala y leyenda: placas opacas con los tokens resueltos del tema activo
  (`--surface-raised`, `--border-strong`, `--fg`, `--muted`, `--entity-*`),
  posición fija (escala abajo-izquierda, leyenda arriba-derecha), sin
  transparencias que dependan del fondo.
- PNG: se compone el mapa temporal (cámara de extensión y raster) y se
  superpone el **mismo SVG rasterizado** con `drawImage` y `toBlob`; no se
  reconstruye a mano en Canvas2D. Mismo contenido que el SVG.
- **Determinismo:** el mismo documento, tema, extensión y opciones producen el
  mismo SVG (orden de capas, etiquetas y leyenda estables) y el mismo PNG.
- **Topes:** SVG 16 MiB, PNG 32 MiB, 4096×2304. Si la extensión completa exige
  más, se reduce la escala sin recortar el contenido y se avisa.
- **Sin archivos en `userData`:** diálogo nativo, temporal en la carpeta destino,
  mapas temporales destruidos y Blob URLs revocadas.

### 10.3 Avisos, errores y éxito

| Situación | Dónde | Texto |
|---|---|---|
| Fondo > 1,5 MiB en SVG (pre) | Aviso del diálogo, `--warning-surface` | «El fondo es grande: si no cabe en el SVG, se omitirá y el resto se exportará igual.» |
| Fondo omitido (post) | Toast/aviso de éxito | «Mapa exportado como «X.svg». El fondo no cabía y se ha omitido.» |
| Fondo ausente o a 0 % | Nota del diálogo | «El fondo no está disponible o está oculto: se exportará sin fondo.» |
| Extensión reducida | Toast/aviso | «La extensión era muy grande: se ha reducido al límite del archivo.» |
| SVG > 16 MiB | Error del diálogo | «El dibujo es demasiado grande para el formato elegido.» |
| Sin capas visibles | Primaria deshabilitada + nota | (de #154) |
| Cancelar el diálogo nativo | — | Silencio; el diálogo de la app sigue abierto |
| Error de escritura | Error del diálogo | (de #154, sin rutas) |

- Los avisos no se muestran dos veces (diálogo + toast) salvo que sean
  **información distinta**: la previsión antes de exportar y el resultado
  después.
- Los errores de exportación no son `assertive` si el diálogo sigue abierto:
  van inline con `role="alert"` en el cuerpo del diálogo.

### 10.4 Importación: mensajes que cambian

- `MAP_GEOJSON_MULTI_GEOMETRY` deja de emitirse; en su lugar:
  - «Se han aplanado N geometrías múltiples en elementos individuales.»
    (aviso de éxito, `polite`) y recuento actualizado.
  - `GeometryCollection` → «El archivo contiene una colección de geometrías.
    Sepáralas en elementos individuales.» (código nuevo
    `MAP_GEOJSON_GEOMETRY_COLLECTION`).
  - Agujeros → dejan de ser error: se importan y se muestran; si el archivo
    trae un polígono con agujeros, se avisa «Los polígonos con agujeros se
    muestran, pero sus vértices no se editan.» una vez por lote.
- El resto de errores de #154 se conservan. El mensaje de éxito usa el recuento
  final (tras aplanar).

---

## 11. Tokens, temas y contraste

### 11.1 Tokens

- **No se añaden tokens globales.** No hay overrides `[data-theme]` nuevos: los
  roles existentes resuelven ambos temas.
- Alias locales dentro de `.wc-map-editor` (una sola fuente por regla):

  ```css
  .wc-map-editor {
    --wc-map-label-halo: var(--surface-raised);
    --wc-map-guide: var(--focus);
    --wc-map-guide-halo: var(--surface-raised);
    --wc-map-overlay: var(--surface-raised);
    --wc-map-overlay-border: var(--border-strong);
    --wc-map-measure: var(--focus);
  }
  ```

- Los colores de etiqueta salen de `--fg`, `--accent`, `--entity-ochre`,
  `--entity-prussian` y `--danger`; no se crea un `--label-*`.
- El relleno de la medida usa `color-mix(in srgb, var(--focus) 12%, transparent)`
  (sin tono hardcodeado). Si el motor no soporta `color-mix`, se pinta solo el
  contorno; no hay color literal de reserva.

### 11.2 Parejas nuevas para §4.5 y `design-tokens.test.ts`

| Pareja | Uso | Claro | Oscuro | Mínimo |
|---|---|---:|---:|---:|
| `--fg` sobre `--surface-raised` | Etiqueta `ink`, escala/leyenda | 15,19:1 | 13,82:1 | 4,5:1 |
| `--accent` sobre `--surface-raised` | Etiqueta `moss` | 7,78:1 | 6,74:1 | 4,5:1 |
| `--entity-ochre` sobre `--surface-raised` | Etiqueta `ochre` | 4,83:1 | 8,24:1 | 4,5:1 |
| `--entity-prussian` sobre `--surface-raised` | Etiqueta `prussian` | 6,09:1 | 8,16:1 | 4,5:1 |
| `--danger` sobre `--surface-raised` | Etiqueta `danger` | 6,68:1 | 7,51:1 | 4,5:1 |
| `--muted` sobre `--surface-raised` | Título de leyenda, meta | 5,58:1 | 6,51:1 | 4,5:1 |
| `--focus` sobre `--surface-raised` | Guías, indicador de ajuste | 7,78:1 | 8,34:1 | 3:1 |
| `--border-strong` sobre `--surface-raised` | Borde de escala/leyenda | 3,84:1 | 3,95:1 | 3:1 |
| `--border-strong` sobre `--surface-sunken` | Borde de la placa contra el mapa | 3,26:1 | 4,90:1 | 3:1 |
| `--warning` sobre `--warning-surface` | Aviso de fondo ausente | 4,96:1 | 6,99:1 | 4,5:1 (texto `--fg`) |

- `--surface-raised` es el fondo de la etiqueta (halo), de la escala y de la
  leyenda; por eso todas las parejas de texto se miden contra él.
- **Automatizadas en `design-tokens.test.ts` con mínimo 4,5:1:**
  `--entity-ochre` sobre `--surface-raised` y `--entity-prussian` sobre
  `--surface-raised` (etiquetas `ochre` y `prussian`), además de las de `--fg`,
  `--accent` y `--danger`. El test falla si cualquiera baja de 4,5:1 en Claro u
  Oscuro.
- El borde `--border-strong` en las placas nuevas garantiza 3:1 **contra el
  mapa** (`--surface-sunken`), algo que `--border` no cumpliría.
- No se usan `--muted` ni tamaños < 12 px para datos críticos de la escala.
- Los ratios se recalculan en el test; si cambia la paleta, se actualizan aquí y
  en el sistema de diseño (§4.5) en la misma tarea.

### 11.3 Matriz de temas

| Elemento | Claro | Oscuro |
|---|---|---|
| Halo de etiqueta | blanco (`neutral-0`) | `neutral-800` |
| Etiqueta `ink` | tinta oscura sobre halo claro | tinta clara sobre halo oscuro |
| Etiqueta `ochre` | ocre oscuro sobre halo claro (4,83) | ocre claro sobre halo oscuro (8,24) |
| Guías y ajuste | bosque oscuro + halo blanco | bosque claro + halo oscuro |
| Escala/leyenda | placa blanca, borde gris fuerte, texto tinta | placa `neutral-800`, borde gris, texto claro |
| Medida | trazo bosque + halo blanco, relleno 12 % | trazo bosque claro + halo oscuro |
| Aviso de fondo | ámbar claro + texto tinta | ámbar profundo + texto claro |
| Raster | la imagen no cambia; el contraste lo dan halo y placas | ídem |

- Ninguna etiqueta, placa o aviso queda invisible en ningún tema. No se usa
  `opacity` para deshabilitar controles.

### 11.4 La regla «ningún texto sobre el mapa», refinada

#154 §13.6 prohíbe pintar **texto de interfaz** sobre el mapa para que nunca
quede ilegible sobre colores arbitrarios. #155 introduce **contenido**
cartográfico y lo hace con garantías:

1. **Etiquetas de contenido:** siempre con halo opaco `--surface-raised`; el
   texto usa un rol con AA **contra el halo** (no contra el mapa). Sin halo no
   hay etiqueta.
2. **Escala y leyenda:** placas opacas `--surface-raised` con borde
   `--border-strong`; son interfaz, pero no están «sobre el mapa»: están sobre
   una superficie propia.
3. **Medida:** la cifra va en la barra de estado; sobre el lienzo solo hay trazo
   y relleno, no texto.
4. **Prohibido sigue siendo** cualquier tooltip, aviso, botón o mensaje flotante
   directamente sobre el mapa. Las placas de estado de #154 no cambian.

Este es el único cambio de la regla y queda registrado como decisión D-155-02.

---

## 12. Microcopy (deltas en `messages.maps.editor.*`)

Todas las claves nuevas viven en `messages.maps.editor`. Las de #154 que cambian
se indican. Nada de cadenas sueltas en componentes; plurales con ICU; números y
fechas con `Intl`.

```ts
editor: {
  // Cambia: la ayuda nombra selección, medida y ajuste.
  help: 'Flechas: mover la selección o el mapa. M: medir. A: ajustar. Esc cancela. Funciona sin conexión.',
  shortcuts: {
    keys: {
      // …las de #154…
      measure: 'M',
      snap: 'A',
      features: '[ · ]',
      nudge: 'Flechas · Shift+flechas',
      addPoint: 'Intro',
    },
    rows: {
      // …las de #154…
      measure: 'Medir distancias y áreas',
      snap: 'Activar o desactivar el ajuste',
      features: 'Elemento anterior y siguiente de la capa activa',
      nudge: 'Mover la selección 1 px (10 con Shift)',
      addPoint: 'Añadir un punto en el centro (herramienta Punto)',
    },
  },
  toolbar: {
    // …las de #154…
    cartographyGroup: 'Cartografía',
    measure: 'Medir',
    cartographyMenu: 'Cartografía',
  },
  cartography: {
    menuLabel: 'Cartografía',
    labels: 'Mostrar etiquetas',
    scale: 'Escala gráfica',
    legend: 'Leyenda',
    snap: 'Ajuste', // el ítem muestra `${snap} · A` con toolbar.withShortcut
    background: 'Fondo del mapa…',
    announcedLabelsOn: 'Etiquetas visibles.',
    announcedLabelsOff: 'Etiquetas ocultas.',
    announcedScaleOn: 'Escala visible.',
    announcedScaleOff: 'Escala oculta.',
    announcedLegendOn: 'Leyenda visible.',
    announcedLegendOff: 'Leyenda oculta.',
    announcedSnapOn: 'Ajuste activado.',
    announcedSnapOff: 'Ajuste desactivado.',
  },
  label: {
    title: 'Etiqueta',
    principalTitle: 'Etiqueta del elemento principal',
    hasLabel: 'Con etiqueta',
    textLabel: 'Texto de la etiqueta',
    textHint:
      'Hasta 200 caracteres. Se muestra en una sola línea; si es muy larga, puede recortarse en el encuadre.',
    textRequired: 'Escribe un texto para la etiqueta.',
    previewLabel: 'Vista previa',
    sizeLabel: 'Tamaño',
    sizeValue: (px: string): string => `${px} px`,
    sizeHint: 'Píxeles de pantalla: no cambia al acercar.',
    colorLabel: 'Color',
    colorAuto: 'Automático (tinta)',
    colorHint: 'Todos los colores cumplen contraste AA sobre el halo.',
    haloLabel: 'Halo reforzado',
    haloHint:
      'Un halo fino mantiene la legibilidad; el reforzado separa mejor la etiqueta del fondo.',
    remove: 'Quitar etiqueta',
    limit: (max: string): string =>
      `Este mapa ya tiene el máximo de ${max} etiquetas.`,
    hiddenNotice: 'Las etiquetas están ocultas en el lienzo.',
    show: 'Mostrar etiquetas',
    announcedAdded: 'Etiqueta añadida.',
    announcedRemoved: 'Etiqueta quitada.',
  },
  features: {
    title: 'Elementos de la capa',
    listLabel: (layer: string): string => `Elementos de «${layer}»`,
    items: { one: '{count} elemento', other: '{count} elementos' },
    showing: (from: string, to: string, total: string): string =>
      `Mostrando ${from}–${to} de ${total}`,
    empty: 'Esta capa no tiene elementos.',
    emptyHint: 'Dibuja el primero con una herramienta de dibujo.',
    hidden: (layer: string): string =>
      `La capa activa «${layer}» está oculta. Hazla visible para seleccionar sus elementos.`,
    showLayer: 'Mostrar capa',
    hint: 'Flechas para recorrer. Intro o Espacio para seleccionar.',
    item: (type: string, index: string): string => `${type} ${index}`,
    itemWithLabel: (type: string, index: string, label: string): string =>
      `${type} ${index} · «${label}»`,
    itemAccessible: (type: string, index: string): string =>
      `${type} ${index}`,
    itemAccessibleWithLabel: (
      type: string,
      index: string,
      label: string,
    ): string => `${type} ${index}, «${label}», con etiqueta`,
    withLabel: 'con etiqueta',
    principal: 'Elemento principal',
    multi: (count: string): string => `${count} seleccionados`,
    multiHint:
      'Los vértices solo se editan con un elemento seleccionado.',
    selectHint: 'Intro o Espacio para seleccionar.',
    selectionReset: (layer: string): string =>
      `Selección reiniciada: capa «${layer}».`,
  },
  coordinates: {
    title: 'Coordenadas',
    longitude: 'Longitud',
    latitude: 'Latitud',
    hint:
      'Grados decimales. Intro o salir del campo para aplicar; Esc descarta.',
    invalidLongitude: 'Escribe una longitud entre -180 y 180.',
    invalidLatitude: 'Escribe una latitud entre -90 y 90.',
    invalidNumber: 'Usa un número con decimales.',
    readOnly: 'La capa de este elemento está bloqueada.',
    nonPoint:
      'Las coordenadas de líneas y polígonos se editan arrastrando sus vértices en el mapa.',
    moved: (count: string): string => `Movido: ${count}.`,
    movedPoint: (longitude: string, latitude: string): string =>
      `Punto movido a ${longitude}, ${latitude}.`,
  },
  measure: {
    tool: 'Medir',
    cursorHint:
      'Haz clic para medir. Intro termina; Esc cancela. La medida no se guarda ni se exporta.',
    distance: 'Distancia',
    area: 'Área',
    readout: (kind: string, value: string): string => `${kind}: ${value}`,
    points: (count: string): string => `${count}`,
    finished: (kind: string, value: string): string =>
      `Medida terminada: ${value}.`,
    finishedArea: (value: string): string => `Área terminada: ${value}.`,
    cleared: 'Medida borrada.',
    areaNeedsThree: 'Un área necesita al menos tres puntos.',
    unit: {
      m: 'm',
      km: 'km',
      m2: 'm²',
      ha: 'ha',
      km2: 'km²',
    },
  },
  scale: {
    label: 'Escala gráfica',
    ariaLabel: (value: string): string => `Escala gráfica: ${value}`,
  },
  legend: {
    title: 'Leyenda',
    row: (layer: string, role: string, count: string): string =>
      `${layer} · ${role} · ${count}`,
    more: (count: string): string => `y ${count} capas más`,
    empty: 'No hay capas visibles con elementos.',
  },
  background: {
    title: 'Fondo del mapa',
    lead:
      'Coloca una imagen de este equipo sobre el mapa. Se guarda en el mundo y viaja con él; no se descargan teselas ni se usa Internet.',
    emptyTitle: 'Sin fondo',
    emptyDescription:
      'Elige una imagen y ajusta sus límites para colocarla sobre el mapa.',
    choose: 'Elegir imagen…',
    replace: 'Reemplazar imagen…',
    formatsHint: 'Formatos admitidos: PNG, JPEG y WebP.',
    previewAlt: 'Vista previa del fondo actual',
    opacityLabel: 'Opacidad',
    opacityValue: (percent: string): string => `${percent} %`,
    opacityHint: 'Al 0 % el fondo se oculta sin quitarlo.',
    boundsLegend: 'Límites del fondo',
    boundsHint:
      'La imagen se estira entre estas coordenadas. Puedes usar la vista que tenías al abrir esta ventana.',
    bounds: {
      west: 'Oeste',
      south: 'Sur',
      east: 'Este',
      north: 'Norte',
    },
    useView: 'Usar la vista actual',
    remove: 'Quitar fondo',
    replaceNotice:
      'Al reemplazar la imagen, la anterior dejará de usarse en este mapa.',
    removeDialog: {
      title: 'Quitar el fondo',
      body:
        'El mapa se mostrará sin fondo. Este cambio se guarda automáticamente.',
      confirm: 'Quitar fondo',
      cancel: 'Cancelar',
    },
    missingTitle: 'El fondo de este mapa ya no está disponible.',
    missingShort: 'El fondo de este mapa no está disponible.',
    missingDescription:
      'El mapa se muestra sin fondo y el resto de capas sigue disponible.',
    chooseOther: 'Elegir otra imagen…',
    removeReference: 'Quitar referencia',
    review: 'Revisar el fondo',
    renderError:
      'No se pudo mostrar el fondo en esta ventana. El mapa sigue disponible.',
    retry: 'Volver a intentarlo',
    errorImport:
      'No se pudo abrir la imagen. Elige otra o inténtalo de nuevo.',
    tooLarge:
      'La imagen es demasiado grande para el mapa. Reduce su tamaño e inténtalo de nuevo.',
    invalidBounds:
      'Revisa los límites: el oeste debe quedar a la izquierda del este y el sur por debajo del norte.',
    saved: 'Fondo del mapa actualizado.',
    removed: 'Fondo del mapa quitado.',
    loading: 'Cargando el fondo…',
  },
  export: {
    // Cambian el lead, las descripciones y la nota.
    lead: 'Se exportan las capas visibles. Elige el encuadre y qué incluir.',
    formats: {
      geojson: {
        label: 'GeoJSON',
        description:
          'Datos vectoriales para otras herramientas. Incluye capas visibles, geometrías y propiedades; no guarda colores, etiquetas, escala ni leyenda.',
      },
      svg: {
        label: 'SVG',
        description:
          'Dibujo vectorial con las capas visibles y, si lo eliges, etiquetas, escala y leyenda.',
      },
      png: {
        label: 'PNG',
        description:
          'Imagen de al menos 1.920 px de ancho con las capas visibles y, si lo eliges, etiquetas, escala y leyenda.',
      },
    },
    extentLegend: 'Extensión',
    extent: {
      current: {
        label: 'Encuadre actual',
        description: 'Lo que se ve en el lienzo.',
      },
      full: {
        label: 'Extensión completa',
        description:
          'Todo el contenido de las capas visibles, con un pequeño margen.',
      },
    },
    contentLegend: 'Contenido',
    includeLabels: 'Incluir etiquetas',
    includeLabelsHint: 'Se incluyen aunque estén ocultas en el lienzo.',
    noLabels: 'Este mapa no tiene etiquetas.',
    geojsonNoOptions: 'GeoJSON no incluye etiquetas, escala ni leyenda.',
    geojsonNoExtent: 'GeoJSON no usa el encuadre.',
    includeScale: 'Incluir escala gráfica',
    includeLegend: 'Incluir leyenda',
    overlaysOnlyRaster: 'La escala y la leyenda solo se incluyen en SVG y PNG.',
    backgroundNote:
      'El fondo se incluye si está visible; en SVG se omite si es demasiado grande.',
    backgroundMissing:
      'El fondo no está disponible o está oculto: se exportará sin fondo.',
    largeBackgroundWarning:
      'El fondo es grande: si no cabe en el SVG, se omitirá y el resto se exportará igual.',
    successWithBackgroundOmitted: (fileName: string): string =>
      `Mapa exportado como «${fileName}». El fondo no cabía y se ha omitido.`,
    successWithExtentCapped: (fileName: string): string =>
      `Mapa exportado como «${fileName}». La extensión era muy grande y se ha reducido al límite del archivo.`,
    // …el resto de claves de #154 se conservan.
  },
  import: {
    // Cambian los mensajes de Multi*/agujeros/colección (§10.4).
    flattened: (count: string): string =>
      `Se han aplanado ${count} en elementos individuales.`,
    holesAccepted:
      'Los polígonos con agujeros se muestran, pero sus vértices no se editan.',
    errors: {
      geometryCollection:
        'El archivo contiene una colección de geometrías. Sepáralas en elementos individuales.',
    },
  },
  announcedMultiSelected: (count: string): string =>
    `${count} seleccionados.`,
  announcedMultiDuplicated: (count: string): string =>
    `${count} duplicados.`,
  announcedMultiRemoved: (count: string): string => `${count} borrados.`,
  canvas: {
    addPointAtCenter: 'Añadir un punto en el centro',
  },
}
```

Deltas fuera de `editor`:

- `maps.editor.export.note` («Solo capas visibles · SVG sin etiquetas») se
  **elimina**.
- `maps.editor.import.errors.multiGeometry` y `holes` se sustituyen por
  `geometryCollection`, `flattened` y `holesAccepted`; no se dejan claves
  huérfanas.
- `maps.editor.background.apply`, `.cancel` y `.pending` se **retiran**: con la
  aplicación inmediata no hay formulario ni espera. El botón de cierre usa
  `messages.components.dialog.close` («Cerrar»), no una clave propia; la
  confirmación de «Quitar fondo» conserva su `removeDialog.cancel`. Queda
  pendiente borrar esas claves del catálogo si alguna sigue existiendo sin uso.
- **Corrección de texto pendiente:** `background.removeDialog.body` no debe
  prometer «deshacerlo con Ctrl+Z» (el estilo no está en el historial); el valor
  de §12 es el correcto.
- El manual §8.6 deja de decir «las etiquetas están previstas», y §8.9 retira
  etiquetas/snap/medida/escala/leyenda/fondo de «Funciones previstas».
- El manual §8.3 explica que los toggles de escala, leyenda y ajuste son de
  sesión y que la opacidad 0 oculta el fondo sin quitarlo.

---

## 13. Atributos estables para E2E

| Atributo | Dónde | Valores |
|---|---|---|
| `data-active-tool` | raíz | añade `measure` |
| `data-measure` | raíz | `idle` \| `drawing` \| `done` |
| `data-snap` | raíz | `on` \| `off` |
| `data-labels` | raíz | `visible` \| `hidden` |
| `data-label-count` | raíz | entero sin formatear |
| `data-scale` | raíz | `on` \| `off` |
| `data-legend` | raíz | `on` \| `off` |
| `data-background` | raíz | `none` \| `loading` \| `ready` \| `missing` \| `error` |
| `data-background-visible` | raíz | `true` \| `false` (opacidad > 0) |
| `data-multi-select` | raíz | `none` \| `single` \| `multi` |
| `data-selection-count` | raíz | entero |
| `data-feature-list` | `ul` de la lista | `true` |
| `data-active-feature-id` | raíz | id de la opción activa (no seleccionada) |
| `data-feature-id` | `li` de la lista | id opaco |
| `data-primary` | `li` | `"true"` en la primaria |
| `data-export-extent` | raíz / diálogo | `current` \| `full` |
| `data-export-labels` | diálogo | `true` \| `false` |
| `data-export-warnings` | — | **No implementado** (límite aceptado, §16): los avisos de exportación se muestran en el toast y en el diálogo, sin atributo |

- Los contadores visibles usan `Intl`; los atributos, el entero crudo.
- Los atributos no dependen del idioma ni del tema.

---

## 14. Criterios de aceptación visual

Se suman a los 16 de #154, que siguen vigentes salvo lo sustituido en §1.2.

1. **Sin scroll horizontal de página** a 1024×700, 1280×800 y 1600×900, rail
   expandido y plegado, con etiquetas de 200 caracteres, nombres de capa de 120
   y 64 capas: `document.documentElement.scrollWidth <= window.innerWidth`.
2. **Banda en una fila** a 1024/1280/1600 con escala de texto normal; si
   envuelve con escala grande, el lienzo mide **≥ 288 px** de alto.
3. **Panel a 1024×700:** al menos **1 fila de capa** completa, **2 filas de
   elementos** y **80 px de detalles** con scroll, sin solapes. A 1280: **3
   filas de capa**, **3 de elementos** y **120 px de detalles**. A 1600: **4 y
   4**, con **160 px** de detalles. El E2E `propiedades: los detalles conservan
   el mínimo del contrato a 1024, 1280 y 1600` verifica los tres mínimos.
4. **Etiquetas:** visibles sobre raster y sobre los cuatro rellenos de capa, en
   ambos temas, con halo fino y reforzado; nunca sin halo. El texto de interfaz
   no se pinta sobre el mapa.
5. **Contraste:** las cinco parejas de etiqueta superan 4,5:1 contra el halo en
   ambos temas (mínimo medido 4,83:1, `ochre` en Claro); `ochre` y `prussian`
   están automatizadas en `design-tokens.test.ts`; escala y leyenda usan
   `--border-strong` y superan 3:1 contra el lienzo.
6. **Medida:** la cifra aparece solo en la barra de estado; la línea/relleno se
   distingue del mapa por el halo; no hay texto flotante ni animación.
7. **Ajuste:** indicador y guías con halo, máx. 2 guías y ≤ 200 px, sin
   animación; el ajuste funciona sobre raster y se aplica al dibujar y editar
   vértices, **no** al arrastrar la forma completa; las guías son ayuda visual y
   no se garantizan en todos los gestos.
8. **Multiselección:** primaria con asas y contorno doble; secundarias con
   contorno discontinuo; el panel escribe «N elementos seleccionados» y
   «Elemento principal»; no se depende del color.
9. **Lista de elementos:** navegable solo con teclado (flechas, Inicio/Fin,
   RePág/AvPág, Intro/Espacio, Shift+Espacio, Esc), con `aria-activedescendant`,
   ventana de 20 y `aria-setsize`/`posinset`; una sola vez por acción en la
   región viva.
10. **Fondo:** estados sin fondo, importando, listo, opacidad 0, ausente y error
    visibles y explicados; el raster va **debajo** de los vectores; el aviso de
    asset ausente está en la barra de estado, no tapa el mapa.
11. **Exportación:** las dos extensiones se eligen; las casillas de etiquetas,
    escala y leyenda se deshabilitan en GeoJSON con su ayuda; el SVG incluye
    `<text>` escapado; el PNG incluye raster; los avisos de fondo omitido y
    extensión reducida aparecen con nombre de archivo y sin rutas.
12. **Temas:** cambiar de tema con el editor abierto no recrea el mapa ni mueve
    la cámara; etiquetas, guías, escala, leyenda, medida y raster se repintan
    sin perder estado; ningún elemento nuevo queda invisible.
13. **Movimiento reducido:** sin transiciones nuevas; todo instantáneo.
14. **axe sin errores críticos** en: editor vacío, con etiqueta seleccionada,
    con multiselección, con fondo ausente, con medida activa, con lista de 20
    filas, con el diálogo de fondo abierto, con el diálogo de exportación y en
    ambos temas.
15. **Solo teclado:** seleccionar desde la lista, inspeccionar, mover con
    flechas, editar longitud/latitud, añadir un punto en el centro, borrar la
    selección, medir una distancia y exportar sin ratón. El dibujo de líneas y
    polígonos se declara limitación visible en la ayuda.
16. **Contenido largo:** 500 etiquetas, 2.000 elementos, nombres de 120 y
    etiquetas de 200 no rompen el layout ni generan scroll horizontal; la lista
    usa la ventana de 20 y el resto se alcanza con scroll.
17. **Miniatura (límite aceptado):** la captura de la lista **no incluye**
    etiquetas, escala, leyenda ni raster; solo la exportación compone la lámina
    completa. La interfaz no promete lo contrario.
18. **Offline:** etiquetas, fondo, medida y exportación funcionan sin red; no
    hay peticiones ni estado de red.
19. **Rendimiento:** 2.000 elementos con 500 etiquetas y 1 raster → **p95
    16,9 ms** (≤ 1,08× el refresco observado, que es el criterio de frames
    perdidos), **60,57 fps** y **0 long tasks** en caliente (3 pasadas); el p95
    absoluto supera 16,67 ms por cuantización de `requestAnimationFrame` y se
    acepta. La garantía se mantiene en **2.000**; no se rebaja a 1.000. El
    arranque en frío de 2.000 no se ha medido (solo caliente) y queda como límite
    declarado.

---

## 15. Decisiones

1. **D-155-01 — Solo dos controles nuevos en la banda** («Medir» y el menú
   «Cartografía»). Escala, leyenda, etiquetas, ajuste y fondo viven en el menú;
   el ajuste está activo por defecto. Evita envolver la banda a 1024 y una
   segunda fila de instrumentos.
2. **D-155-02 — Etiquetas como contenido con halo obligatorio**, no como
   interfaz flotante: halo fino/reforzado, nunca apagado; colores de rol AA
   contra `--surface-raised`; sin glifos remotos ni HTML. Matiza #154 §13.6
   (§11.4).
3. **D-155-03 — Mostrar/ocultar etiquetas es un toggle de sesión**; quitar una
   etiqueta es una acción del elemento con historial. El export decide por su
   propia casilla, independiente del lienzo, y lo dice.
4. **D-155-04 — Multiselección de una sola capa**, primaria editable y
   secundarias de solo contorno; sin asas con más de una selección. Mantiene
   coherentes «duplicar/borrar en lote», la primaria y el panel.
5. **D-155-05 — Ajuste discreto:** punto de 7 px, guías cortas (≤ 2, ≤ 200 px),
   sin anuncios por evento. El ajuste se explica en la ayuda, no con ruido.
6. **D-155-06 — La medida es efímera y se lee en la barra de estado**; unidades
   con umbrales fijos (m/km/ha/km²) y anuncio solo al terminar. Nunca se
   exporta.
7. **D-155-07 — Escala y leyenda apagadas en el editor y marcadas en el
   export**; placas opacas con borde `--border-strong` para 3:1 contra el mapa.
   El overlay de leyenda resume 6 filas + «y N más»; el export no trunca.
8. **D-155-08 — Fondo debajo de los vectores**, opacidad 0 = oculto, límites por
   defecto = vista al abrir el diálogo, **aplicación inmediata y cierre con
   «Cerrar»** (sin paso de guardado). Asset ausente = mapa sin fondo, con aviso
   y sin perder datos.
9. **D-155-09 — Propiedades se reparte 50/55/60 %**, Capas mínimo 8,5 rem
   (≤1120 y ventanas bajas) y 16,5 rem desde 1121 px con ≥760 px de alto, lista
   de elementos máx. 4,5/6/8 rem y detalles mínimo 5/7,5/10 rem; el panel tiene
   scroll vertical de seguridad. Es el cambio de layout que hace usable el teclado
   AA y sustituye el 32 % de #154.
10. **D-155-10 — Coordenadas de punto editables con 7 decimales**, `Intro`/blur,
    `Esc` revierte y una ráfaga = un paso. Líneas y polígonos siguen por ratón.
11. **D-155-11 — «Extensión completa» = todo el contenido de las capas
    visibles; las ocultas no se exportan (ratificada el 2026-11-30).** Se
    mantiene la regla de #154 y **no se añade** la casilla «Incluir capas
    ocultas». Para exportar una capa oculta, el usuario debe mostrarla antes.
    El manual §8.6 lo explicará y este contrato deja de tener decisiones
    abiertas.
12. **D-155-12 — Límites declarados, no silenciosos:** sin dibujo complejo por
    teclado, sin edición de agujeros, sin PDF/impresión, sin tiles/estilos
    remotos, sin colaboración, sin colisiones de etiquetas, sin multiselección
    entre capas y sin fuente de etiqueta configurable.

---

## 16. Hallazgos y riesgos

- **[ALTO] Banda a 1024 con dos controles nuevos y escala grande.** Puede
  envolver y costar 44 px de lienzo. — Iconos de 32 px, sin etiquetas visibles,
  grupos `role="group"`, `flex-wrap`, `min-width:0`; probar 1024 con escala
  «grande» y exigir lienzo ≥ 288 px.
- **[ALTO] Etiquetas sobre fondos arbitrarios.** Un color de rol puede quedar
  ilegible sobre un relleno o raster. — Halo obligatorio (fino mínimo) y AA
  contra `--surface-raised`; probar los 5 roles × 4 rellenos × 2 temas × raster;
  `ochre` en Claro es la pareja más justa (4,83:1).
- **[ALTO] Texto de interfaz sobre el mapa.** La tentación de pintar la escala o
  la medida como texto flotante rompería #154. — Placas opacas y lectura en la
  barra; la única excepción son las etiquetas de contenido (§11.4).
- **[ALTO] Dos scrolls en Propiedades a 700 px.** Puede haber trampa de foco o
  contenido inalcanzable. — Lista y detalles hermanos, `tabIndex=0` cuando
  haga falta, `scroll-padding`, probar con teclado y axe; la lista conserva
  ≥ 2 filas a 1024 y los detalles ≥ 80 px (E2E de §2.3).
- **[ALTO] Lista de 2.000 elementos.** Montar todas las filas y anunciar cada
  flecha rompe el rendimiento y el lector de pantalla. — Ventana de 20,
  `aria-setsize`/`posinset`, sin anuncios por flecha, selección solo con
  Intro/Espacio.
- **[MEDIO] 500 etiquetas por frame — cerrado.** La medición de 2026-11-30 da
  **p95 16,9 ms, 60,57 fps y 0 long tasks** con 2.000 elementos, 500 etiquetas
  y 1 raster en caliente. La diferencia con 16,67 ms es cuantización de rAF. La
  garantía se mantiene en 2.000 y **no se rebaja a 1.000**.
- **[MEDIO] Raster en el build empaquetado.** La fuente `canvas` con canvas fuera
  del DOM puede fallar. — Validar en F2/F4; fallback documentado en ADR 0036
  (`connect-src blob:` + image source, con enmienda); la UI muestra el estado
  `error` sin romper el mapa.
- **[MEDIO] Asset ausente tras reemplazar o purgar.** La purga del asset
  anterior deja una referencia sin imagen. — Aviso al reemplazar, «Quitar
  referencia» y estado `missing` sin perder el resto del mapa; sin promesa de
  deshacer.
- **[MEDIO] Raster fuera del SVG por tamaño.** Un fondo grande se omite y el
  usuario puede pensar que falló el export. — Aviso pre y post, y nombre de
  archivo en el mensaje.
- **[MEDIO] Área de polígonos auto-intersectados.** La cifra es aproximada. — Se
  documenta y no se promete precisión catastral.
- **[MEDIO] Límites del fondo que cruzan el antimeridiano.** Puede producir un
  raster invertido. — Se rechazan con mensaje de validación.
- **[MEDIO] Cambio de altura del panel.** Sustituye el 32 % de #154 (ahora
  50/55/60 %) y puede dejar menos filas de capa a 1024. — Capas mínimo 8,5 rem y
  16,5 rem, detalles mínimo 80/120/160 px, scroll vertical de seguridad y E2E de
  §2.3; QA mide, no estima.
- **[BAJO] Saturación de la barra de estado.** Medida + multiselección + aviso +
  guardado pueden envolver. — `flex-wrap`, prioridad de avisos y anuncios
  agrupados; la página gana scroll vertical.
- **[BAJO] Iconos nuevos.** Regla, etiqueta, brújula, imagen, imán, lista y
  escala. — SVG inline de 20 px, `currentColor`, `aria-hidden`; sin librería.

### 16.1 Límites aceptados de la implementación (2026-11-30)

Se documentan como límites de producto, no como fallos abiertos:

- **Miniatura sin composición cartográfica.** La captura de la lista no incluye
  etiquetas, escala, leyenda ni raster; solo el lienzo de #154. La composición
  completa existe en la exportación SVG/PNG y la interfaz no promete otra cosa.
- **Snap al arrastrar la feature completa no disponible.** El ajuste funciona
  al dibujar y al editar vértices; con «Seleccionar», arrastrar una forma mueve
  su geometría sin pegar los vértices a otros elementos.
- **Guías de alineación no garantizadas en todos los gestos.** El indicador de
  ajuste cubre dibujo y vértices, pero las guías pueden no aparecer según la
  herramienta o el punto de agarre. Son ayuda visual; la posición ajustada se
  guarda igual y la prueba verifica la geometría.
- **Cold start de 2.000 no medido.** La evidencia de rendimiento es en caliente
  (tres pasadas, mediana); el arranque en frío de 2.000 no forma parte de la
  garantía medida y no se promete.
- **`data-export-warnings` no implementado.** No hay atributo con la lista de
  avisos; los avisos de exportación se ven en el toast y en el diálogo. Es un
  límite de instrumentación, no de comportamiento.
- **Cambios del fondo sin deshacer.** Opacidad, límites, reemplazo y quitado se
  autoguardan con el estilo, pero el historial de #154 solo cubre el documento:
  no se revierten con `Ctrl+Z`. La copia del diálogo de «Quitar fondo» que
  promete deshacerlo queda pendiente de corregir para no prometer de más.

---

## 17. Límites declarados (lo que NO se promete)

- **Dibujo complejo por teclado.** Líneas y polígonos se dibujan con ratón; por
  teclado se selecciona, inspecciona, mueve, edita coordenadas de un punto,
  añade un punto en el centro y borra.
- **Edición de vértices de agujeros.** Los agujeros se importan, se pintan con
  `evenodd`, se exportan, se mueven, se duplican, se borran y se rotulan; no se
  editan vértice a vértice.
- **Multiselección entre capas.** Solo dentro de la capa activa.
- **Etiquetas:** sin colisiones, sin rotación, sin multilínea, sin fuente
  configurable, sin etiquetas en GeoJSON.
- **Medida:** sin historial, sin persistencia, sin export y con área aproximada
  en polígonos auto-intersectados.
- **Fondo:** sin teselas, estilos remotos, proveedores, rotación ni
  antimeridiano; sin galería de assets existentes (se elige un archivo del equipo
  y se guarda en el mundo); **sin deshacer en el historial** (el estilo no forma
  parte del historial de documentos): opacidad, límites, reemplazo y quitado se
  autoguardan pero no se revierten con `Ctrl+Z`.
- **Exportación:** sin capas ocultas (la extensión completa abarca solo las
  visibles), sin PDF ni impresión; SVG con el fondo omitido si supera 1,5 MiB;
  topes 16 MiB/32 MiB/4096×2304.
- **Colaboración, cuentas y nube:** no existen.
- **Parser:** `Multi*` se aplana con aviso; `GeometryCollection` se rechaza.

---

## 18. Piezas de implementación (sin inventar componentes)

| Pieza | Acción | Base reutilizada |
|---|---|---|
| `map-editor-toolbar.tsx` | Adaptación | `IconButton`, `Menu` (`checkable`, `triggerContent`), grupos `role="group"` |
| `map-label-controls.tsx` | Nuevo | `TextAreaField`, `SelectField`, `Checkbox`, `input[type=range]` de #154, `Button` |
| `map-feature-list.tsx` | Nuevo | `role="listbox"` propio + estilos del panel; sin componente nuevo de lista |
| `map-coordinates-editor.tsx` | Nuevo | `TextField` (type text, spellCheck false), `fieldset`/`legend` |
| `map-background-dialog.tsx` | Nuevo | `Dialog`, `TextField`, `Checkbox`, `Button`, slider nativo |
| `map-measure-readout.tsx` | Nuevo | Texto de la barra de estado (sin componente) |
| `map-scale-bar.tsx` | Nuevo | Placa DOM; estilos de placa existentes (`.wc-map-viewer__plate`) como base |
| `map-legend.tsx` | Nuevo | Placa DOM; muestra `.wc-map-swatch` de #154 |
| `map-editor-properties.tsx` | Adaptación | `DisclosureSection` + h4 + `Badge` + estilos de panel |
| `map-export-dialog.tsx` | Adaptación | `Dialog`, `RadioGroup`, `Checkbox`, `TextField` |
| `map-editor-view.tsx` | Adaptación | overlays, barra de estado, aviso de fondo, atributos E2E |
| `map-icons.tsx` | Extracción/ampliación | SVG inline 20 px, trazo 1,6, `currentColor` |
| `maps/editor/labels.ts` | Nuevo (dominio) | layout puro, sin DOM |
| `maps/editor/measure.ts`, `scale-bar.ts`, `legend.ts` | Nuevos (dominio) | geometría pura, `Intl` |
| `maps/editor/snap.ts`, `alignment.ts` | Nuevos (dominio) | proyección y tolerancia |
| `maps/editor/multiselect.ts`, `keyboard-edit.ts`, `export-extent.ts` | Nuevos | puros |
| `maps/editor/svg.ts`, `export-plan.ts` | Adaptación | `<text>`, escala, leyenda, raster |
| `styles/map-editor.css` | Adaptación | alias locales, lista, detalles, overlays |
| `messages/es.ts` | Adaptación | claves de §12 (sin huérfanas) |

- **No** se añaden `TextField`/`Checkbox`/`Menu` nuevos ni una librería de
  iconos; si un campo necesita `onBlur`/`onKeyDown`, se resuelve con un wrapper
  (`onBlurCapture`/`onKeyDownCapture`) o con una ampliación **compatible** del
  componente, decidida en el plan de implementación.
- **CSS**: todo dentro de `.wc-map-editor` y los estilos existentes; sin hex, sin
  `[data-theme]` nuevos, sin `overflow-x: hidden` en `body`/`html`.
- **Manual**: actualizar §8.3 (banda Cartografía, panel y toggles), §8.4
  (etiquetas, ajuste, multiselección, medida), §8.6 (extensiones y opciones,
  dejando explícito que la extensión completa incluye solo las capas visibles y
  que las ocultas no se exportan), §8.8/§8.9 (fondo, límites y retirada de
  «previstas»), y el glosario.
- **Sistema de diseño**: añadir a §10.10 el párrafo de #155 y a §4.5 las parejas
  de §11.2 al implementar (F7).

---

## 19. Verificación para QA (resumen operativo)

1. **Layout:** 1024/1280/1600 × rail expandido/plegado × tema × escala de texto
   normal/grande; `scrollWidth <= innerWidth`; panel 50/55/60; 1/3/4 filas de
   capa y 2/3/4 de elementos; detalles 80/120/160 px (E2E de §2.3); banda sin
   envolver a tamaño normal.
2. **Temas:** matriz de §11.3 en Claro y Oscuro, incluida la etiqueta `ochre`
   (4,83:1) y el borde `--border-strong` de las placas.
3. **Etiquetas:** crear, editar texto/tamaño/color/halo, ocultar, quitar,
   duplicar/borrar el elemento, capa bloqueada, límite de 500, 200 caracteres,
   sobre raster y sobre los cuatro rellenos.
4. **Teclado:** lista (flechas/Inicio/Fin/RePág/AvPág/Intro/Espacio/Shift+Espacio/
   Esc), nudge 1/10, coordenadas (Intro/blur/Esc/errores), añadir punto en el
   centro, `[`/`]`, `M`, `A`, borrar en lote, exportar.
5. **Ajuste/alineación:** vértice, borde, feature, prioridad, tolerancia,
   exclusión de la activa, ocultas; guías máx. 2 y ≤ 200 px; sin animación; snap
   en dibujo y vértices, no al arrastrar la forma completa.
6. **Multiselección:** Shift+clic, marquesina, primaria editable, sin asas,
   arrastre en grupo, duplicar/borrar en lote, cambio de capa reinicia.
7. **Medida:** distancia y área con valores conocidos, unidades y umbrales,
   `Esc`, cambio de herramienta, sin historial ni export.
8. **Escala/leyenda:** cálculo 1-2-5, posición, 6 filas + «y N más», export sin
   truncar, `role=img`/`group` y contraste.
9. **Fondo:** importar, cancelar, reemplazar, opacidad y límites aplicados en
   vivo, «Cerrar» sin revertir, opacidad 0/100, límites inválidos, antimeridiano,
   asset ausente, error de render, export SVG grande y PNG.
10. **Exportación:** dos extensiones, casillas por formato, etiquetas ocultas en
    el lienzo pero incluidas, fondo omitido/atribuido, extensión reducida, nombre
    y toasts sin rutas, sin archivos en `userData`.
11. **Miniatura (límite aceptado):** no incluye etiquetas, escala, leyenda ni
    raster; se comprueba que la interfaz no lo promete.
12. **Accesibilidad:** axe en los nueve estados de §14.14, en ambos temas;
    `prefers-reduced-motion`; foco tras abrir/cerrar menú y diálogos; anuncios
    moderados (sin ráfagas por pulsación).
13. **Rendimiento:** 2.000 elementos con 500 etiquetas y 1 raster → p95 16,9 ms
    (≤ 1,08× el refresco observado), 60,57 fps y 0 long tasks en caliente; la
    garantía se mantiene en 2.000 (sin bajar a 1.000). El cold start de 2.000 no
    se mide ni se promete.

*Documento de diseño, 2026-11-30. No implementa código; es el contrato que
`tdd-ddd-architect` y `qa-reviewer` deben cumplir.*
