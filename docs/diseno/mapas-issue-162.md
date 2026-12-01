# Contrato UI/UX — #162 «Medición explícita de distancia y área»

> **Issue:** #162 — sub-issue de #160 (herramienta Medir de #155).
> **Fecha:** 2026-12-01.
> **Estado:** contrato de diseño **vinculante para `tdd-ddd-architect`**. No
> implementa código ni CSS de producción; fija ubicación, componente, estados,
> teclado, tokens, textos y criterios de aceptación visual. Se puede implementar
> sin volver a decidir diseño.
> **Base:** [contrato de #155](mapas-issue-155.md) (§3.3 herramienta Medir,
> §6.1 medida, §9.3 regiones vivas, §11.4 interfaz sobre el mapa) y el plan de
> `task-architect` en `tasks/task-issue-162.json` (2026-12-01). Este documento
> **solo añade** lo que #162 cambia: no reescribe ninguna decisión de #155.
> **Sistema:** [sistema de diseño v2](sistema-de-diseno.md), tokens de
> `src/renderer/styles/tokens/*.css`. **Sin tokens globales nuevos.**

## 0. Alcance

- Se añade **un** control: el selector de modo de medida, con dos opciones
  excluyentes, **Distancia** y **Área**.
- No hay pantalla nueva, ni tokens nuevos, ni cambios de layout global, ni
  segunda fila de instrumentos. La banda sigue con 17 mandos (D-155-01).
- Solo renderer. Sin IPC, documento, base de datos, historial ni exportación.
- Lo ya decidido por `task-architect` queda firme: `mode: 'distance' | 'area'`
  de sesión, distancia por defecto en cada activación, los puntos se conservan
  al cambiar de modo, distancia que nunca cierra ni rellena, área con perímetro
  solo al terminar, guardas de `Intro` por modo y `Esc` que borra sin salir de
  Medir.

---

## 1. Ubicación: barra de estado, no menú Cartografía

### 1.1 Decisión

El selector vive en la **barra de estado**, como **primer** elemento de la fila,
**antes** de la lectura. No se usa el menú Cartografía.

### 1.2 Por qué la banda no sirve (verificado)

El ancho de la banda a 1024×700 con rail expandido es **736 px** (§2.2 de #155)
y ya alberga 17 mandos de 32 px. Sumando botones (544 px), seis filetes de grupo
(30 px), huecos internos (28 px) y relleno y borde (10 px), el contenido actual
mide **≈ 612 px**: quedan **≈ 124 px** de holgura con la escala de texto normal.

- El selector más estrecho con texto («Distancia» + «Área» a 12 px) mide
  **117,6 px** más 2 px de hueco: **entra por unos 4 px**, un margen que
  desaparece con la escala de texto «grande» (≈ 127 px) y que obliga a que la
  banda envuelva a dos filas, contra el criterio de #155 («a 1024×700 sin
  envolver, la banda no supera una fila»).
- Además, la banda **prohíbe el texto visible** (§3.1 de #155: «ningún texto
  visible en la banda»); un selector de modo sin texto visible dependería de
  iconos ambiguos o de un tooltip, que no sirve como etiqueta.

Por eso el selector no entra en la banda de forma estable. Es un control de
sesión, no un instrumento de dibujo, y su sitio natural es junto a la lectura
que cambia.

### 1.3 Por qué el menú Cartografía queda descartado

El menú ya tiene cinco ítems, se cierra al elegir y oculta su estado: la opción
activa no se ve sin abrir el menú, el cambio exige dos clics y el `menuitemradio`
no puede convivir con el conmutador de tooltip sin convertirse en un segundo
lugar donde vive la misma verdad. La barra de estado es visible en el momento
exacto en que importa y su texto se lee junto al número. **No se fija por tanto
el patrón de menú**; queda descartado, no pendiente.

### 1.4 Ancho real disponible (barra de estado)

La barra ocupa el ancho de la etapa. Cálculo con rail de 240 px, relleno de
página de 24 px por lado, panel de propiedades de 240 px (hasta 1279 px),
280 px (1280–1519 px) o 320 px (desde 1520) y hueco de rejilla de 16 px:

| Ventana | Estado de paneles | Ancho de la barra |
|---|---|---:|
| 1024 | panel abierto (240) | **480 px** |
| 1024 | panel cerrado | 736 px |
| 1024 | rail plegado (64 px) y panel abierto | 656 px |
| 1280 | panel abierto (280) | 696 px |
| 1280 | panel cerrado | 992 px |
| 1600 | panel abierto (320) | 976 px |
| 1600 | panel cerrado | 1312 px |

### 1.5 Medición de los textos reales (2026-12-01)

Medido en Chromium con las pilas reales del proyecto (`Segoe UI` para interfaz,
`Cascadia Mono` para la barra), reproduciendo las reglas de
`.wc-map-editor__statusbar` de `map-editor.css` (`gap: 8px 16px`, mono 13 px,
`flex-wrap: wrap`):

| Texto | 13 px | 14 px (escala «grande») |
|---|---:|---:|
| Selector (Distancia + Área, 12 px UI) | 117,6 | ≈ 127 (escala «grande») |
| `Medir · Distancia · Haz clic para empezar.` | 321,5 | 344,5 |
| `Medir · 4 puntos · 12,4 km` | 199,6 | 213,3 |
| `Medir · Distancia: 1.240,5 km` | 221,7 | 237,9 |
| `Medir · Área: 3,25 ha · Perímetro: 2,4 km` | 313,9 | 336,3 |
| Guardado (`Guardado` + `hace 2 min`) | 145,1 | 156 |
| Aviso de capa (`La capa activa «…» está oculta.` + botón) | 385,5 | — |

Resultado de la simulación con la barra a **480 px**:

| Escenario | Alto de la barra | Desbordamiento horizontal |
|---|---:|---|
| Distancia vacía (selector + lectura + guardado) | 55 px (2 líneas) | ninguno (`scrollWidth = 480`) |
| Distancia en curso (4 puntos) | 55 px (2 líneas) | ninguno |
| Distancia terminada (1.240,5 km) | 55 px (2 líneas) | ninguno |
| Área terminada + perímetro | 55 px (2 líneas) | ninguno |
| Aviso de capa + selector | 99 px (3 líneas) | ninguno |

- A **480 px** el selector y la lectura **comparten la primera línea** en todos
  los estados (peor caso: 118 + 16 + 314 = **448 px ≤ 480 px**); el bloque de
  guardado cae a la segunda línea, alineado a la derecha.
- A **696 px o más** (1280 con el panel abierto y de ahí en adelante) todo cabe
  en **una** línea de 32 px.
- El peor caso teórico (escala de texto «grande» y lectura de área con
  perímetro) suma 127 + 16 + 336 = **479 px**: cabe por 1 px y, si no cupiera,
  la lectura **envuelve por sus propios segmentos** (`<span>` separados) porque
  la barra ya es `flex-wrap: wrap`. **Nunca hay scroll horizontal ni
  solapamiento**: los hijos de la barra no se superponen; envuelven.

**Conclusión:** el radiogroup en la barra de estado es viable a 1024×700 sin
scroll horizontal ni solapamiento. Se fija esa ubicación.

### 1.6 Coste vertical aceptado

A 1024×700 quedan ≈ 458 px de cuerpo. Con el selector, la barra pasa de los
28 px mínimos a **55 px** en el caso normal (lienzo 288 + barra 55 + ayuda ≈ 40 +
huecos 16 = 399 px) y a **99 px** en el caso del aviso de capa (443 px). En ese
último estado, y solo con la capa activa oculta o bloqueada, la página puede
ganar **scroll vertical**; está permitido desde #154 §2.4. No se permite scroll
horizontal en ningún caso.

### 1.7 Regla del aviso de capa

El selector se renderiza **siempre** que la herramienta Medir esté activa
(`tool === 'measure'`), **también** cuando el aviso de capa oculta/bloqueada
sustituye a la lectura en la barra. Motivo: el modo sigue siendo un estado
activo de la herramienta y ocultar su control dejaría al usuario sin poder
cambiarlo y sin verlo. El aviso conserva su sitio (`flex: 1 1 12rem`) y envuelve
a su segunda línea; el selector nunca se desplaza.

---

## 2. Anatomía y contrato accesible

### 2.1 Estructura

```text
div.wc-map-editor__statusbar
├─ div.wc-measure-mode[role=radiogroup][aria-label="Modo de medida"]
│     [data-measure-mode-selector="true"]        ← solo con Medir activo
│  ├─ button[type=button][role=radio][aria-checked]
│  │     [tabindex=0|-1][data-measure-mode-option="distance"] «Distancia»
│  └─ button[type=button][role=radio][aria-checked]
│        [tabindex=0|-1][data-measure-mode-option="area"] «Área»
├─ p.wc-map-editor__tool-state                    ← lectura (sin cambios de rol)
│  └─ span … «Medir» · «Distancia» · «Haz clic para empezar.»
│        (o «N puntos» · «12,4 km»)
├─ div.wc-map-editor__layer-notice                ← solo si la capa está oculta/
│                                                    bloqueada; sustituye a la lectura
└─ div.wc-map-editor__save[role=group]            ← sin cambios
```

- **Orden visual y de DOM:** selector → lectura → (aviso de capa) → guardado.
  El guardado conserva `margin-inline-start: auto`.
- El selector es el **primer** hijo para que sobreviva al aviso de capa y para
  que la lectura quede a su derecha, como «modo · valor».
- Se **reutilizan** las clases y el comportamiento de la barra; no se añade una
  segunda fila ni un contenedor con scroll propio.

### 2.2 Semántica

| Elemento | Atributos y por qué |
|---|---|
| Contenedor | `role="radiogroup"`, `aria-label="Modo de medida"` (clave `modeGroup`). Sin `aria-orientation`: el valor por defecto (horizontal) es el correcto. |
| Opciones | `<button type="button" role="radio">` con `aria-checked="true|false"`. Se usan botones, no `<input type=radio>`, para que **los atajos globales (`M`, `Esc`) sigan funcionando con el foco dentro del selector** y para que `Intro`/`Espacio` actúen igual. |
| Nombre accesible de cada opción | El propio texto visible: «Distancia» / «Área». Sin `aria-label` que lo repita. |
| Estado | `aria-checked` (obligatorio en este rol) **más** texto visible **más** filete inferior de 2 px. Nunca solo color. |
| Tabla de atajos | Se añade una fila en «Atajos»: `← · →` → «Cambiar entre distancia y área». |

No se usa `aria-pressed`: no es un conmutador independiente, es una opción
excluyente dentro de un grupo. No se usa `role="tablist"`: no hay paneles.
No se añade `aria-live` al grupo, a la lectura ni a la barra.

### 2.3 Orden de tabulación y foco

- Con Medir **inactivo** el selector **no existe** en el DOM: cero tab stops.
- Con Medir **activo** es **un solo tab stop**: la opción marcada (`tabindex=0`);
  la otra queda en `-1`. Es el patrón de tabindex móvil que ya usa `tabs.tsx`.
- Orden completo: banda (…, Medir) → lienzo → **selector de modo** → guardado
  (solo si hay acción de reintento/conflicto) → panel de capas → Propiedades →
  ayuda y «Atajos».
- El foco se dibuja con el anillo global (`outline: 2px solid var(--focus)`,
  `outline-offset: 2px`), visible sobre la barra en Claro y Oscuro.
- **Regla de desmontaje:** si el selector desaparece porque Medir se desactiva
  (`M`, clic en el conmutador, cambio de herramienta o pérdida del motor)
  mientras contiene el foco, el foco pasa al conmutador **Medir** de la banda;
  si estuviera deshabilitado, al lienzo. Nunca se deja el foco en `body`.

### 2.4 Teclado

| Tecla | Acción |
|---|---|
| `Tab` / `Shift+Tab` | Entra o sale del grupo por la opción marcada (un solo tab stop). |
| `→` / `↓` | Siguiente opción (con vuelta de la última a la primera). **Selecciona** al moverse. |
| `←` / `↑` | Opción anterior (con vuelta). **Selecciona** al moverse. |
| `Inicio` | Primera opción (**Distancia**) y la selecciona. |
| `Fin` | Última opción (**Área**) y la selecciona. |
| `Espacio` | Selecciona la opción enfocada si no estaba marcada. Un botón nativo también responde a `Intro`. |
| `Intro` | Selecciona la opción enfocada si no estaba marcada. No termina la medida (el foco está en un control, regla de #154). |
| `Esc` | No lo gestiona el grupo: cae en el atajo global, **borra la medida y permanece en Medir**; el foco sigue en la opción marcada. |
| `M` | Atajo global: activa o desactiva Medir. Al desactivar, se aplica la regla de desmontaje (§2.3). |

- Navegar con flechas **no** borra los puntos: el cambio de modo conserva la
  geometría y recalcula la lectura.
- Clic en la opción ya marcada: no dispara cambio, no reanuncia y no toca los
  puntos (`onSelect` debe comparar con el modo actual antes de actuar).
- `Home`/`End`/flechas hacen `preventDefault()` para no desplazar la página.

### 2.5 E2E: atributos estables

| Atributo | Dónde | Valores |
|---|---|---|
| `data-measure-mode` | raíz `.wc-map-editor` | `distance` \| `area` (estado de sesión; existe siempre) |
| `data-measure-mode-selector` | contenedor del grupo | `"true"`; ausente cuando Medir está inactivo |
| `data-measure-mode-option` | cada opción | `distance` \| `area` |
| `role="radiogroup"` / `role="radio"` + `aria-checked` | grupo y opciones | fuente de verdad para `getByRole` |
| `data-tool="measure"` / `data-active-tool="measure"` | sin cambios (#155) | — |
| `data-measure` | raíz, sin cambios | `idle` \| `drawing` \| `done` |

Selectores recomendados en el spec: `getByRole('radiogroup', { name: 'Modo de medida' })`,
`getByRole('radio', { name: 'Área' })`, `expect(root).toHaveAttribute('data-measure-mode','area')`.

---

## 3. Aspecto, medidas y tokens

### 3.1 Medidas

| Propiedad | Valor |
|---|---|
| Alto de cada opción | **2 rem (32 px)** (`min-block-size`, `box-sizing: border-box`) |
| Ancho mínimo | **2 rem (32 px)**; crece con el texto (`padding-inline: var(--space-2)`) |
| Separación entre opciones | **2 px** (mismo ritmo que `.wc-map-editor__toolbar-group`) |
| Radio | `var(--radius-sm)` |
| Tipografía | `var(--font-ui)`, `var(--text-xs)` (12 px; 13 px con escala «grande»), peso 500 en ambos estados (sin cambio de peso, para no reflowar la barra) |
| Borde | 1 px `var(--border-strong)` en ambos estados |
| Fondo sin marcar | `transparent` |
| Fondo marcado | `var(--selection)` |
| Indicador de marcado | `box-shadow: inset 0 -2px 0 var(--accent)` (2 px, mismo lenguaje que la herramienta activa de la banda) |
| Texto | `var(--fg)` en ambos estados |
| `:hover` | `border-color: var(--accent)` (sin cambiar el fondo) |
| Foco | anillo global `2 px var(--focus)` + `offset 2 px` |
| Movimiento | **ninguno**: sin `transition` |

Nada de caja contenedora propia visible: el `div` del grupo no pinta borde ni
fondo; son las dos opciones con su borde las que forman el control. El ritmo
vertical es exactamente 32 px, como los mandos de la banda.

### 3.2 Contraste (recalculado el 2026-12-01)

Superficie de la barra = `--bg` (no tiene fondo propio). Mínimo AA: 4,5:1 para
texto, 3:1 para componentes y estados.

| Pareja | Uso | Claro | Oscuro | Mínimo |
|---|---|---:|---:|---:|
| `--fg` sobre `--bg` | texto sin marcar | 13,82:1 | 16,43:1 | 4,5:1 |
| `--fg` sobre `--selection` | texto marcado | 11,44:1 | 11,22:1 | 4,5:1 |
| `--accent` sobre `--selection` | filete de 2 px marcado | 5,86:1 | 5,47:1 | 3:1 |
| `--accent` sobre `--bg` | filete contra la barra | 7,08:1 | 8,01:1 | 3:1 |
| `--focus` sobre `--bg` | anillo de foco | 7,08:1 | 9,92:1 | 3:1 |
| `--focus` sobre `--selection` | anillo sobre la opción marcada | 5,86:1 | 6,78:1 | 3:1 |
| `--border-strong` sobre `--bg` | límite de cada opción | 3,50:1 | 4,70:1 | 3:1 |
| `--muted` sobre `--bg` | lectura existente | 5,07:1 | 7,74:1 | 4,5:1 |

- **No se usa `--border`** como límite de control: 1,23:1 (Claro) y 1,57:1
  (Oscuro) no llegan a 3:1 y solo vale como divisor decorativo.
- **No se usa `--surface` ni `--surface-raised`** como fondo del control: 1,05:1
  y 1,02:1 sobre `--bg` no identifican el control; se reservan a hover de otros
  componentes.
- El estado marcado no depende solo de la diferencia de fondo (1,2:1): lo
  declaran el filete de 2 px (≥3:1), el texto y `aria-checked`.
- `--border-strong` sobre `--selection` da 2,90:1 (Claro) y 3,21:1 (Oscuro); no
  es una pareja exigible porque el borde se mide contra la barra, no contra el
  relleno interior de la opción.
- Sin tokens nuevos y sin overrides `[data-theme]`.

### 3.3 HTML/CSS de referencia (especificación, no producción)

```css
.wc-measure-mode {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  min-width: 0;
  font-family: var(--font-ui);
}

.wc-measure-mode__option {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 2rem;
  min-block-size: 2rem;
  padding-inline: var(--space-2);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--fg);
  font: inherit;
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  white-space: nowrap;
  cursor: pointer;
}

.wc-measure-mode__option:hover:not([aria-checked='true']) {
  border-color: var(--accent);
}

.wc-measure-mode__option[aria-checked='true'] {
  background-color: var(--selection);
  box-shadow: inset 0 -2px 0 var(--accent);
}
```

Sin `transition` (y, por tanto, nada que desactivar con `prefers-reduced-motion`).

---

## 4. Estados y anuncios

La barra **no** es una región viva. La única región viva es la existente
`#wc-map-editor-announcer` (`role="status"`, `polite`, `atomic`), y **solo** se
escribe en los momentos marcados «Anuncia» de la tabla. Los clics no anuncian.

| Estado | Selector | Lectura (texto exacto) | Anuncia |
|---|---|---|---|
| Medir inactivo | **ausente del DOM** | segmentos de herramienta de #154 | — |
| Activar Medir (M o clic) | visible, **Distancia** marcada | `Medir · Distancia · Haz clic para empezar.` | «Medir activado: distancia.» |
| Vacío en Área (0 puntos) | visible, **Área** marcada | `Medir · Área · Haz clic para empezar.` | — (ya se anunció al cambiar de modo) |
| Distancia, 1 punto | Distancia | `Medir · 1 punto` | — |
| Distancia, 2+ puntos | Distancia | `Medir · 4 puntos · 12,4 km` | — |
| Distancia terminada (2+ puntos) | Distancia | `Medir · Distancia: 12,4 km` | «Distancia terminada: 12,4 km.» |
| `Intro` en Distancia con 1 punto | Distancia | `Medir · 1 punto` (no cambia) | «Una distancia necesita al menos dos puntos.» |
| Área, 1–2 puntos | Área | `Medir · 2 puntos` (sin cifra) | — |
| Área, 3+ puntos en curso | Área | `Medir · 4 puntos · 3,25 ha` | — |
| Área terminada | Área | `Medir · Área: 3,25 ha · Perímetro: 2,4 km` | «Área terminada: 3,25 ha; perímetro 2,4 km.» |
| `Intro` en Área con <3 puntos | Área | no cambia | «Un área necesita al menos tres puntos.» |
| Cambio a Área con 3+ puntos | Área | `Medir · 4 puntos · 3,25 ha` | «Modo área.» |
| Cambio de modo con puntos y <3 | el nuevo | recalculada | «Modo área. Un área necesita al menos tres puntos.» / «Modo distancia.» |
| `Esc` | conserva el modo | vuelve al vacío del modo | «Medida borrada.» |
| Cambio de herramienta, capa o diálogo | **desaparece** | segmentos de herramienta | **silencio** (regla de #155) |
| Guardado / error de guardado | sin cambios | `wc-map-editor__save` | los de #154, sin cambios |
| Aviso de capa oculta/bloqueada | **sigue visible** | aviso en lugar de la lectura | los de #154, sin cambios |

- **Una sola región viva:** no se crea una segunda `aria-live` ni se marca la
  lectura como `role="status"`. La lectura cambia a cada clic y anunciarla sería
  ruido (§9.3 de #155).
- **Duplicidad aceptada:** con el foco en el grupo, el lector anuncia la opción
  («Área, seleccionado») y además la región viva emite «Modo área…». Se acepta
  porque el aviso de los tres puntos solo existe ahí; no se añade una lógica de
  supresión por modalidad de entrada.
- La cifra terminada no se repite al cambiar de modo: solo se anuncia el modo.
- Los estados de guardado y el aviso de capa conservan exactamente sus textos y
  su prioridad de #155.

---

## 5. Matriz de temas

| Elemento | Claro | Oscuro |
|---|---|---|
| Opción sin marcar | texto tinta sobre papel, borde gris fuerte 3,50:1 | texto claro sobre tinta, borde 4,70:1 |
| Opción marcada | fondo arena (`--selection`), texto tinta 11,44:1, filete bosque 5,86:1 | fondo arena profundo, texto claro 11,22:1, filete claro 5,47:1 |
| Hover | borde bosque (7,08:1) | borde verde claro (8,01:1) |
| Foco | anillo bosque 7,08:1 | anillo verde claro 9,92:1 |
| Lectura | `--muted` 5,07:1 | `--muted` 7,74:1 |

No hay ningún estado con `opacity` ni color literal. Ningún texto o límite queda
invisible en ninguno de los dos modos.

---

## 6. Ventana

| Ancho | Qué cambia |
|---|---|
| **1024** | Barra de 480 px con el panel abierto: selector y lectura en la línea 1 (≤ 448 px), guardado en la línea 2. Barra 55 px; 99 px si hay aviso de capa. Sin scroll horizontal; el lienzo conserva sus 288 px mínimos salvo en el estado con aviso, que puede añadir scroll vertical de página. |
| **1280** | Barra de 696 px (panel de 280): selector, lectura y guardado en **una** línea de 32 px. |
| **1600** | Barra de 976 px (panel de 320): sobra espacio; la lectura no se trunca, el guardado sigue a la derecha. |

- A los tres anchos `document.documentElement.scrollWidth <= window.innerWidth`.
- El selector no introduce ningún `min-width` nuevo en la cadena de flex; la
  lectura mantiene `min-width: 0` y `overflow-wrap: anywhere`.
- Sin puntos de ruptura nuevos: no hay `@media` para el selector.

---

## 7. Accesibilidad: comprobaciones

- **axe**: `role="radio"` dentro de `role="radiogroup"` con `aria-checked`
  booleano en ambos; sin roles inventados; sin `tabindex` positivo.
- **Teclado**: recorrido completo (Tab, flechas, Inicio/Fin, Espacio/Intro) sin
  trampas; `Esc` y `M` siguen funcionando con el foco en el grupo.
- **Foco**: visible en los dos temas; nunca se pierde al desmontar el selector.
- **No solo color**: texto visible + filete de 2 px + `aria-checked`.
- **Movimiento**: cero transiciones; `prefers-reduced-motion` no cambia nada.
- **Zoom/escala grande**: la opción crece con el token de texto y la fila
  envuelve; no se recorta ni se corta el texto.
- **Contenido largo**: «Distancia» y «Área» son cortas; aun así
  `white-space: nowrap` solo dentro de la opción (nunca en la lectura).

---

## 8. Textos (claves de `messages.maps.editor.measure`)

Se **reutilizan** `distance` y `area` como etiquetas de las opciones (mismo
texto, una sola fuente). Claves nuevas:

```ts
measure: {
  // se conservan: tool, distance, area, readout, points (ICU), cleared,
  // areaNeedsThree, unit, announcedOff

  // NUEVAS
  modeGroup: 'Modo de medida',
  announcedOnDistance: 'Medir activado: distancia.',
  modeAnnouncedDistance: 'Modo distancia.',
  modeAnnouncedArea: 'Modo área.',
  modeAreaNeedsThree: 'Modo área. Un área necesita al menos tres puntos.',
  emptyHint: 'Haz clic para empezar.',
  distanceNeedsTwo: 'Una distancia necesita al menos dos puntos.',
  perimeter: 'Perímetro',
  finishedDistance: (value: string): string =>
    `Distancia terminada: ${value}.`,
  finishedAreaWithPerimeter: (area: string, perimeter: string): string =>
    `Área terminada: ${area}; perímetro ${perimeter}.`,

  // CAMBIAN (se retiran las versiones antiguas)
  // cursorHint → una por modo
  cursorHintDistance:
    'Haz clic para medir una distancia. Intro termina; Esc cancela. La medida no se guarda ni se exporta.',
  cursorHintArea:
    'Haz clic para dibujar el área. Tres puntos como mínimo; Intro termina, Esc cancela. La medida no se guarda ni se exporta.',
}
```

- `finished` y `finishedArea` quedan sin uso y se eliminan del catálogo (el
  catálogo es tipado; no se dejan claves muertas).
- `announcedOn` se sustituye por `announcedOnDistance`: con distancia por
  defecto en cada activación, no existe una ruta «Medir activado: área.»; el
  cambio de modo se anuncia con `modeAnnouncedArea`. No se crea una clave que
  nunca se emite.
- `modeAnnouncedArea` y `modeAreaNeedsThree` son dos frases completas; no se
  concatenan cadenas para componer el aviso. La variante con recordatorio se
  emite **solo con menos de tres puntos**: con tres o más se anuncia «Modo
  área.» y no se afirma algo falso.
- La lectura se compone con los segmentos existentes:
  `tool` · `distance|area` · `emptyHint` (vacío) y
  `readout(kind, value)` para terminado, incluido `perimeter`.
- **Atajos** (`messages.maps.editor.shortcuts`): añadir

  ```ts
  keys: { mode: '← · →' },
  rows: { mode: 'Cambiar entre distancia y área' },
  ```
- Nada de cadenas sueltas en componentes; cifras y plurales con `Intl` y las
  utilidades existentes.

---

## 9. Notas para la implementación y riesgos

- **Spec E2E existente:** `tests/e2e/map-editor-tools.spec.ts` afirma
  `await expect(statusbar(page)).not.toContainText(editor.measure.distance)`
  tras `Esc`. Con el selector visible en Medir esa aserción deja de ser cierta
  (el texto «Distancia» está en la opción, no en la lectura). Hay que acotarla a
  `.wc-map-editor__tool-state` y añadir las comprobaciones de §2.5. No es un
  problema de diseño: es una prueba que cambia de contrato.
- **Un `M` desde el grupo de opciones** no cambia el modo ni borra puntos:
  desactiva la herramienta y devuelve el foco al conmutador.
- **Zoom del sistema / escala «grande»**: la fila puede envolver; ninguna
  variante produce desbordamiento horizontal (verificado por simulación).
- **Riesgo residual:** con aviso de capa, Medir activo y guardado sucio a
  1024×700 la barra mide 99 px y la página puede ganar scroll vertical. Se
  acepta (§1.6); no se acepta scroll horizontal.
- **Sin dependencias, sin tokens nuevos, sin override de tema, sin animación.**

## 10. Pendiente de decisión del usuario

Ninguna decisión bloqueante. El contrato se puede implementar tal cual. Si el
usuario prefiere que el selector **desaparezca** mientras la barra muestra el
aviso de capa (en lugar de permanecer visible, §1.7), es un cambio de una regla
y no afecta a nada más; queda anotado aquí y **no** se da por tomado.
