# Contrato UI/UX — #153 «Mapas M2-02a: persistencia, CRUD y visor de solo lectura»

> **Issue:** #153 — sub-issue de #81 (M2-02a).
> **Fecha:** 2026-11-28.
> **Estado:** **implementado en #153** (2026-11-28). Se conserva como contrato de
> referencia y evidencia de las decisiones de UI/UX. **#154 sustituye** las
> partes que dejan de ser ciertas (visor de solo lectura, «Editar» previsto y
> visibilidad de sesión) con [`mapas-issue-154.md`](mapas-issue-154.md); este
> documento no se reescribe. **Vinculante para `tdd-ddd-architect`.**
> Este documento no implementa código ni modifica tokens.
> **Alcance:** lista de mapas por mundo, creación, edición de metadatos, duplicado,
> eliminación con confirmación, restauración desde papelera y visor MapLibre de
> solo lectura con pan/zoom, encuadre, visibilidad de capas, teclado y captura
> explícita de miniatura. El editor de dibujo queda para #154.
> **Dependencia:** [ADR 0034](../adr/0034-editor-mapas-m2-02.md), que fija el
> modelo de documento/estilo/bounds, la migración `0010_maps`, los contratos IPC
> y los límites (8 MiB de documento, 64 capas, 2.000 features). Este contrato no
> reabre esas decisiones; donde haya discrepancia sobre datos o seguridad,
> prevalece el ADR.
> **Base normativa:** [sistema de diseño v2](sistema-de-diseno.md) (ADR 0025,
> D-048), ADR 0033 (spike M2-01) y los tokens reales de
> `src/renderer/styles/tokens/*.css`. El laboratorio `maps-spike` es interno: su
> lenguaje, su CSS y sus módulos no se reutilizan como producto.
> **Criterio de lectura:** lo marcado como «previsto» no se presenta como
> disponible; lo marcado como «nuevo» requiere componente propio y pruebas. Las
> secciones 10 y 13 conservan el lenguaje del momento del contrato; la
> implementación y sus residuales se verifican en la sección 15.6.

## 0. Resumen y principios

La rebanada abre el dominio de mapas **sin editor**: se pueden crear y organizar
mapas por mundo y consultarlos en un visor de solo lectura que conserva la
identidad editorial de World Craft. La lista es una mesa de trabajo de tarjetas
con miniatura 16:9 o marca procedural; el visor es un lienzo cartográfico
opaco, sin teselas remotas, con panel de capas y una única acción de escritura
explícita: guardar la miniatura del encuadre actual.

Reglas que gobiernan todas las decisiones siguientes:

1. **Una acción primaria por pantalla.** En la lista, «Crear mapa». En el visor
   no hay primaria: «Editar» está previsto y la captura de miniatura es una
   acción secundaria en el menú `⋯`.
2. **El lienzo no se encierra en una tarjeta.** La jerarquía la dan la
   superficie hundida del mapa y el espacio, no un borde decorativo.
3. **Ningún texto sobre el mapa.** Placas, ayudas y controles viven sobre
   `--surface-raised` opaco; el estado del visor va debajo del lienzo.
4. **Dos temas, una identidad.** El fondo del mapa y los colores de capa se
   resuelven con roles del tema; no hay hex libres en el documento de estilo.
5. **Solo tokens existentes.** No se añaden roles globales; el visor usa una
   capa local de alias sobre `--surface-sunken` y `--entity-*`.
6. **Escritorio.** Ratón y teclado, ventana mínima 1024×700, rail expandido o
   plegado. Sin drawer, sin gestos táctiles y sin puntos de ruptura móviles.
7. **Honestidad de alcance.** El botón «Editar» se marca como previsto; el
   manual y la interfaz no prometen dibujo hasta #154.
8. **La miniatura es una acción explícita.** Se captura cuando el usuario lo
   pide desde el visor, nunca de forma automática en cada guardado.

---

## 1. Rutas, navegación y estados de `AppView`

### 1.1 Entrada y salida

- **Sin ítem de Mapas en el rail.** `NAV_ITEMS` sigue con Inicio y Mundos,
  Papelera en el rail y Ajustes en el pie. Mapas es un módulo **dentro del
  mundo**, no una entrada global.
- Se entra desde la **navegación modular del mundo** (`WorldModuleNav`):
  «Mapas» deja de ser texto previsto y pasa a ser un `<button>` con
  `onOpenMaps`. `plannedModules` queda en Manuscrito y Grafo; la nota al pie no
  cambia.
- Cadena de vistas: `world → maps → map`. «Volver» del visor vuelve a la lista;
  «Volver» de la lista vuelve al mundo; el mundo vuelve a Inicio. Son
  `<button>` fantasma, no enlaces ni historial del navegador.

### 1.2 Tipos y estado

```ts
// src/renderer/shell/views.ts
export type AppView =
  | 'home' | 'search' | 'worlds' | 'world' | 'entities' | 'entity'
  | 'trash' | 'settings' | 'samples' | 'maps-spike'
  | 'maps' | 'map';

// src/shared/contracts/preferences.ts
PERSISTED_APP_VIEWS = [... , 'maps', 'map']; // lastView, nunca navega
```

- `AppShell.WORLDS_VIEWS` añade `'maps'` y `'map'` para que el rail marque
  **Mundos** como `aria-current="page"`.
- `App` añade `selectedMapId: string | null` y:
  - `openMaps()` → fija `selectedMapId = null`,
    `recentLocation = { kind:'world', worldId }` y `goToView('maps')`.
  - `openMap(id)` → fija `selectedMapId`, `recentLocation` a mundo y
    `goToView('map')`.
  - `openWorld()` y el borrado de mundo limpian `selectedMapId` (igual que
    `entityId`).
  - `confirmDelete` de mundo añade `'maps'` y `'map'` a las `lastView` que
    vuelven a Inicio.
- **Título de la barra superior:** nombre del mundo en `maps` y en `map` (mismo
  criterio que Fichas y Ficha). Si el mundo no está cargado, respaldo
  `messages.shell.views.maps` / `.map`; el resto de la vista incoherente cae en
  Inicio.
- **Hashes:** no se añaden rutas públicas. `lastView` se guarda pero no navega;
  no hay deep link a un mapa y **no se persiste el id del mapa** en #153.
- **Carga diferida:** `MapViewerPage` se importa con `lazy()` y un boundary
  propio (mismo patrón que `MapsSpikeBoundary`); el chunk incluye MapLibre pero
  **no Terra Draw**, que es de #154. Si el chunk falla: alerta «No se pudo
  cargar el visor» + «Reintentar» (recarga) + «Volver a los mapas».

### 1.3 Búsqueda y paleta

- `SearchKind` añade `'map'`; `messages.search.kinds.map = 'Mapas'`;
  `SearchPage` añade la opción al filtro de tipo y `SearchKindIcon` un glifo de
  **mapa plegado** (24×24, trazo 1.6, `aria-hidden`).
- `App.openSearchHit`: si `hit.kind === 'map'` → `openWorld(hit.worldId)` y
  después `openMap(hit.sourceId)`. La paleta reutiliza el mismo manejador y
  muestra «Mapas · Mundo» sin código nuevo.
- La búsqueda encuentra por nombre y descripción. No hay filtro local de mapas
  en #153.

### 1.4 Acciones de la barra superior

| Vista | `primaryAction` del shell | `⋯` del shell | Acción primaria de la página |
|---|---|---|---|
| `maps` | ninguna | ninguna | **Crear mapa** en la cabecera (o en el vacío) |
| `map` | ninguna | ninguna | ninguna; «Editar» está previsto |

---

## 2. Pantalla de lista (`maps`)

### 2.1 Jerarquía y estructura

```text
main
└─ div.wc-page.wc-page--maps
   ├─ div.wc-page__header
   │  ├─ Button ghost «Volver al mundo»
   │  └─ Button primary «Crear mapa»   (solo si hay mapas)
   ├─ header.wc-page__intro
   │  ├─ h2#wc-maps-title «Mapas»      (serif 32 px, tabIndex=-1)
   │  └─ p.wc-page__lead
   ├─ div.wc-maps__meta                (Badge de recuento + nota de papelera)
   ├─ [loading] div aria-busy + 4 esqueletos + status oculto
   ├─ [error]   section.wc-alert role=alert + reintento + volver
   ├─ [empty]   EmptyState (h2, «Crear mapa»)
   └─ [ready]   ul.wc-map-grid > li > MapCard + «Cargar más mapas» + live region
```

- La cabecera se pinta siempre, incluso en carga y error, para que «Volver al
  mundo» esté disponible desde el primer frame.
- El botón «Crear mapa» de la cabecera se **oculta** cuando el estado es
  `loading`, `error` o vacío sin mapas: en el vacío la primaria vive dentro del
  `EmptyState` (una sola primaria por pantalla). Con al menos un mapa, la
  cabecera la muestra.
- **No hay filtros ni ordenación** en #153; el orden es `updatedAt DESC` y lo
  fija el proceso principal.

### 2.2 Rejilla y tarjeta

- `ul.wc-map-grid`: `display:grid; grid-template-columns: repeat(auto-fill,
  minmax(17rem, 1fr)); gap: var(--space-4); list-style:none; margin:0;
  padding:0`.
- `auto-fill` (no `auto-fit`) a propósito: un único mapa no se convierte en una
  miniatura gigante de 736 px. Con 1 tarjeta quedan pistas vacías a la derecha.
- `li { min-width:0 }`.

```text
article.wc-map-card[aria-labelledby=titleId]
├─ div.wc-map-card__media          // 16:9, aria-hidden
│  ├─ MapMark (si no hay miniatura o la imagen falla)
│  └─ img[alt=""][loading=lazy][decoding=async]
├─ div.wc-map-card__body
│  ├─ div.wc-map-card__heading
│  │  ├─ h3.wc-map-card__title#titleId
│  │  └─ Badge neutral «N capas» (opcional, ver meta)
│  ├─ p.wc-map-card__description   // 2 líneas, texto completo en el DOM y en title
│  └─ p.wc-map-card__meta          // capas · elementos · time
└─ div.wc-map-card__actions
   ├─ Button secondary «Abrir» (aria-label «Abrir «X»»)
   └─ Menu «Acciones de «X»» → Editar datos · Duplicar · Eliminar (danger)
```

- La tarjeta **no es clicable entera**; «Abrir» y `⋯` son los únicos controles
  (mismo criterio que `WorldCard`).
- `article`: `display:flex; flex-direction:column; block-size:100%;
  min-width:0; border-radius:var(--radius-md); background:var(--surface);
  overflow:hidden; transition: background-color 120ms`. Hover y
  `:focus-within`: `--surface-raised`. Sin borde ni sombra.
- Media: `aspect-ratio:16/9; background:var(--surface-sunken);
  border-block-end:1px solid var(--border); overflow:hidden`. Imagen
  `object-fit:cover; inline-size:100%; block-size:100%`.
- Cuerpo: `padding:var(--space-4); display:flex; flex-direction:column;
  gap:var(--space-2); min-width:0`.
- Título: `font-family:var(--font-content); font-size:var(--text-lg);
  font-weight:600; line-height:1.4; overflow-wrap:anywhere`.
- Descripción: `--muted`, 2 líneas con `-webkit-line-clamp:2`; el texto
  completo permanece en el DOM (accesible) y en `title`. Si falta o está en
  blanco: «Sin descripción.».
- Meta: `font-family:var(--font-mono); font-size:var(--text-sm);
  color:var(--muted)`; segmentos separados por `·` con CSS (no se concatenan
  cadenas en TSX):
  - capas: `3 capas` / `1 capa` / `Sin capas`;
  - elementos: `128 elementos` / `1 elemento` / `Sin elementos`;
  - `<time dateTime=ISO title="fecha y hora completas">Actualizado
    {relativo}</time>` con `Intl.RelativeTimeFormat` (misma función que Mundos).
- Acciones: `padding:0 var(--space-4) var(--space-4); display:flex;
  gap:var(--space-2); margin-block-start:auto`. «Abrir» secundario de 32 px;
  `⋯` fantasma con tooltip.
- **Miniatura:** `assetUrl(thumbnailAssetId, 'thumb')`. Si
  `thumbnailAssetId === null` o la imagen falla, se pinta `MapMark`
  (decorativo, ver §4.7). El fallo de imagen no rompe la tarjeta y no muestra
  icono de imagen rota. Toda miniatura nueva capturada desde el visor aparece
  al volver a la lista (la lista se recarga al montar).

### 2.3 Recuento, paginación y estados

- Meta de la lista:
  - `<Badge tone="neutral">` con `messages.maps.list.count(n)` cuando
    `nextCursor === null`; `countAtLeast(n)` («N o más mapas») mientras haya
    más páginas.
  - Nota: `messages.maps.list.trashNote` en `wc-page__note`, solo si hay al
    menos un mapa.
- Tamaño de página propuesto: **24** (`MAPS_PAGE_LIMIT`). Cursor opaco, mismo
  patrón que la papelera.
- «Cargar más mapas»: `Button secondary`, centrado bajo la rejilla, visible si
  `nextCursor !== null`; `loading` mientras pide. Al terminar, el foco
  **permanece en el botón** y una región `aria-live="polite"` oculta anuncia
  `loadedMore(n)`. Si el botón desaparece porque ya no hay más, el foco pasa a
  «Abrir» de la última tarjeta.
- Error al paginar: el mismo botón reintenta y debajo aparece
  `p.wc-field__error[role=alert]` con `loadMoreError`.
- Carga inicial: contenedor `aria-busy="true"`, 4 tarjetas esqueleto
  `aria-hidden` y `role="status"` oculto «Cargando los mapas…». Los esqueletos
  respetan `prefers-reduced-motion` (sin pulso).
- Error inicial: `section.wc-alert[role=alert]` con título, descripción,
  **Volver a intentar** (secundario) y **Volver al mundo** (fantasma). Nunca se
  pinta la rejilla a medias.
- Vacío: `EmptyState` con título «Todavía no hay mapas», descripción que
  menciona el editor previsto y acción primaria **Crear mapa**. El vacío del
  contenedor recibe `tabIndex={-1}` para ser destino de foco.
- **Nunca** se muestra un 0 engañoso: si el contrato no entregara
  `layerCount`/`featureCount`, se omite el segmento correspondiente (no se
  enseña «0 capas» por desconocimiento).

---

## 3. Diálogos de crear, editar, duplicar y eliminar

Base: `Dialog` existente (`<dialog>` nativo, velo, foco atrapado, `Escape`,
retorno de foco). Ancho 36 rem (móvil no aplica); cuerpo con scroll interno;
pie con acciones al final. Ningún diálogo se cierra mientras hay una petición
(`dismissible={!pending}`).

### 3.1 Crear / editar metadatos (`MapFormDialog`, nuevo)

- **Modo creación:** título «Crear mapa». Lead: «Ponle un nombre para
  reconocerlo en la lista. Podrás cambiar estos datos cuando quieras.»
- **Modo edición:** título «Editar datos del mapa». Sin lead. Campos
  precargados.
- Campos:
  1. **Nombre** (`TextField`, `required`, `maxLength=120`,
     `autoFocusOnOpen`). Etiqueta «Nombre», placeholder «Por ejemplo, «Costa
     norte»». Ayuda no visible salvo error.
  2. **Descripción** (`TextAreaField`, opcional, `maxLength=1000`,
     `resize:vertical`, mínimo 6 rem). Etiqueta «Descripción», placeholder
     «Para qué sirve este mapa, qué región cubre…».
  3. Contador bajo la descripción, alineado a la derecha, `--font-mono`,
     `--text-sm`, `--muted`: «0 / 1.000 caracteres» (con `Intl`, sin hardcodear
     el 1.000).
- Sin selector de estilo ni de fondo: el estilo v1 se crea con el mapa y el
  fondo raster es #155. **No se muestra un control deshabilitado de estilo.**
- La miniatura no se captura en este diálogo: no hay lienzo. La captura es una
  acción explícita del visor (§4.6). No se genera automáticamente al guardar.
- Validación al enviar (no al teclear):
  - nombre vacío → error bajo el campo «Escribe un nombre para el mapa.» +
    `aria-invalid` + foco al campo;
  - nombre >120 (solo posible por programa) → «El nombre no puede superar los
    120 caracteres.»;
  - descripción >1.000 → «La descripción no puede superar los 1.000
    caracteres.»;
  - si el servicio rechaza por nombre duplicado (`MAP_NAME_TAKEN`), error de
    campo «Ya hay un mapa con ese nombre en este mundo.»;
  - error de formulario: `p.wc-form__error[role=alert]` con «No se pudo crear
    el mapa. Inténtalo de nuevo.» / «No se pudieron guardar los cambios.
    Inténtalo de nuevo.».
- Acciones: **Cancelar** (fantasma) + **Crear mapa / Guardar cambios**
  (primario). Mientras guarda: `loading`, `disabled` en ambos, `aria-busy` en
  el diálogo. `Enter` en Nombre envía; `Escape` cierra si no está pendiente.
- Foco inicial: Nombre. Al cerrar: foco al elemento indicado en §3.5.
- Éxito: cierra, toast `created(name)` / `updated(name)` y actualiza la tarjeta
  **en su sitio** (sin reordenar) para que el foco no se pierda.

### 3.2 Duplicar (`MapDuplicateDialog`, nuevo)

- Título: `Duplicar «X»`.
- Cuerpo: «Se copiarán el nombre, la descripción, las capas y los elementos del
  mapa. La copia será independiente: los cambios en uno no afectarán al otro.»
- Campo único: **Nombre del nuevo mapa**, precargado `Copia de X` (recortado
  para no superar 120 con el prefijo), `autoFocusOnOpen`, selección completa al
  enfocar.
- Acciones: **Cancelar** + **Duplicar mapa** (primario). Éxito: toast
  `duplicated(name)`, recarga de la primera página y foco en la nueva tarjeta.
- El duplicado puede no tener miniatura (si la copia no comparte el asset); la
  tarjeta cae en `MapMark` sin estado de error hasta que se capture una nueva.

### 3.3 Eliminar (`WorldConfirmDialog` reutilizado)

No se crea componente nuevo: `WorldConfirmDialog` ya es genérico (`title`,
`body`, `confirmLabel`, `tone`, `pending`, `onClose`, `onConfirm`). Solo se usa
con copy de mapas; se anota la deuda de nombre interno.

- Título: `Eliminar «X»` (`danger`).
- Cuerpo: «El mapa se moverá a la Papelera con sus capas y elementos. Podrás
  recuperarlo desde allí; nada se borra de forma definitiva hasta que vacíes la
  papelera.»
- Acciones: **Cancelar** (`data-autofocus`) + **Mover a la papelera**
  (`danger`). El foco inicial está en Cancelar, nunca en la acción destructiva.
- `Escape` cierra; con `pending` no se puede cerrar ni con Escape ni con el
  botón de cerrar.
- Error: inline `role="alert"` «No se pudo mover el mapa a la papelera.
  Inténtalo de nuevo.» sin cerrar.
- Éxito: toast `deleted(name)`, se quita la tarjeta y el foco pasa a la
  siguiente «Abrir»; si no queda ninguna, a **Crear mapa** del vacío.

### 3.4 Restauración desde la papelera

No hay «deshacer» en la lista ni en el toast. La recuperación vive en
**Papelera** y se anuncia en el copy del borrado. Cambios de UI:

- `TRASH_GROUPS = ['worlds','entities','maps','entityTypes']`; nuevo
  `kind: 'map'` y `TrashMapItem { kind, id, name, worldId, worldName,
  worldDeletedAt, deletedAt }`.
- Nueva sección «Mapas» con fila `TrashRow` (icono de mapa plegado, `Mundo: X`,
  fecha, «Restaurar», «Eliminar definitivamente»). Si el mundo está en
  papelera, se reutiliza la insignia y el aviso existentes.
- `TrashEmptyResult.purged` añade `maps`; el resumen del vaciado incluye
  «N mapas»; el diálogo de purga añade `bodyMap`: «Se eliminará este mapa, sus
  capas y sus elementos, y su miniatura.». La nota «Las imágenes y los archivos
  del equipo no se borran» se mantiene para las imágenes del usuario.
- Foco y `loadedMore` de la papelera no cambian.

### 3.5 Foco al cerrar diálogos abiertos desde una tarjeta

Los diálogos se abren desde el menú `⋯`, cuyo ítem es transitorio. Para que el
foco no caiga en un nodo desmontado:

| Acción | Foco al cerrar |
|---|---|
| Crear (éxito) | «Abrir» de la tarjeta nueva |
| Editar (éxito o cancelar) | «Abrir» de la tarjeta editada |
| Duplicar (éxito) | «Abrir» de la copia |
| Eliminar (éxito) | «Abrir» de la tarjeta en la misma posición; si no hay, **Crear mapa** del vacío |
| Eliminar (cancelar) | «Abrir» de la tarjeta original |

Se implementa con un foco diferido tras el cierre (`requestAnimationFrame`), no
confiando en el `previousFocus` del `<dialog>`.

---

## 4. Visor de solo lectura (`map`)

### 4.1 Composición

```text
div.wc-map-viewer
├─ div.wc-page__header.wc-map-viewer__bar
│  ├─ Button ghost «Volver a los mapas»
│  ├─ div.wc-map-viewer__identity   (min-width:0; flex:1 1 14rem)
│  │  ├─ h2#wc-map-title             (serif 22 px, overflow-wrap:anywhere)
│  │  └─ p.wc-map-viewer__meta       (mono 13 px: capas · elementos · time)
│  └─ div.wc-map-viewer__tools
│     ├─ Group «Edición»: Button secondary disabled «Editar» + Badge neutral «Previsto»
│     ├─ role=group aria-label="Vista del mapa": IconButton «Alejar», «Acercar», «Encuadrar el mapa»
│     ├─ Button secondary «Capas» con aria-expanded y aria-controls="wc-map-layers"
│     └─ Menu «⋯» «Acciones del mapa» → «Guardar miniatura con este encuadre»
├─ p.wc-map-viewer__hint#wc-map-planned-hint   («…Este mapa es de solo lectura.»)
├─ p.wc-map-viewer__thumbnail-status            (role=status / role=alert)
└─ div.wc-map-viewer__body[data-layers="open|closed"]
   ├─ section.wc-map-viewer__stage[aria-labelledby="wc-map-title"]
   │  ├─ div.wc-map-viewer__canvas-frame
   │  │  ├─ div.wc-map-viewer__canvas        (contenedor MapLibre)
   │  │  └─ div.wc-map-viewer__plate         (vacío / todo oculto; opaco)
   │  ├─ p.wc-map-viewer__status             (mono: «Zoom 3,4 · norte arriba»)
   │  └─ p.wc-map-viewer__help#wc-map-help   (instrucciones de teclado)
   └─ aside.wc-map-viewer__layers#wc-map-layers[aria-labelledby="wc-map-layers-title"]
      ├─ header: h3 «Capas» + p «2 de 3 capas visibles»
      ├─ [vacío] h4 «Este mapa no tiene capas» + descripción
      └─ ul de capas: Checkbox + muestra de color + ayuda «Regiones · 12 elementos»
```

- Alturas: `block-size: calc(100dvh - var(--topbar-height) - var(--space-7) -
  var(--space-9)); min-block-size: 24rem; display:flex; flex-direction:column;
  gap:var(--space-3)`. Con 1024×700 y densidad cómoda son **564 px**; el body
  ocupa el resto.
- La barra admite `flex-wrap: wrap`; a 1024 cabe en una fila con nombres
  normales y pasa a dos/tres filas con nombres extremos. El nombre **no se
  trunca**.
- Barra: `min-block-size:2.5rem; gap:var(--space-3) var(--space-4);
  align-items:center`.
- Hint: `--text-sm`, `--muted`, máximo 68ch, visible siempre. No es un tooltip:
  explica el «Previsto» y la solo lectura a simple vista.
- `aside` de capas: `background:var(--surface);
  border-radius:var(--radius-md); padding:var(--space-4); min-height:0;
  display:flex; flex-direction:column`.
- Body: `display:grid; grid-template-columns:minmax(0,1fr) 15rem;
  gap:var(--space-4); flex:1; min-height:0`. A ≥1280: `17.5rem`.
- Stage: `display:flex; flex-direction:column; gap:var(--space-2);
  min-width:0; min-height:0`.
- Marco del lienzo: `flex:1; min-block-size:20rem; padding:2px;
  background:var(--surface-raised); border-radius:var(--radius-md);
  overflow:hidden; border:1px solid var(--border-strong)`. El relleno de 2 px
  garantiza que el anillo de foco tenga una superficie de contraste detrás.
- Lienzo: `position:relative; inline-size:100%; block-size:100%`. MapLibre
  ocupa todo.
- Placas de estado (vacío, todo oculto, carga): `position:absolute;
  inset-block-start:50%; inset-inline-start:50%;
  transform:translate(-50%,-50%); max-inline-size:min(28rem,
  calc(100% - 2*var(--space-4))); padding:var(--space-4);
  background:var(--surface-raised); border:1px solid var(--border);
  border-radius:var(--radius-md); color:var(--fg); text-align:center`.
  **Ningún texto se pinta directamente sobre el mapa.**

### 4.2 Cabecera del visor

- `h2` con el nombre del mapa (fuente de contenido, 22 px, 600).
- Meta en mono 13 px, `--muted`, tres segmentos: capas, elementos y `<time>`
  relativo con `title` completo.
- `Editar`: `Button variant="secondary" disabled` + `Badge tone="neutral"`
  «Previsto» + `aria-describedby="wc-map-planned-hint"`. El botón deshabilitado
  no entra en el orden de tabulación; la insignia y el hint visible son la
  explicación real. **No** se usa un tooltip como única explicación de un
  control deshabilitado.
- «Encuadrar el mapa»: `IconButton` con `label` y `tooltip`; deshabilitado si
  no hay elementos visibles. La explicación del deshabilitado es la propia
  placa del lienzo («Todas las capas están ocultas…»), no un tooltip.
- «Capas»: `aria-expanded` y `aria-controls`; al plegar, `hidden` en el
  `aside`, el lienzo crece y el foco permanece en el botón.
- Zoom: `map.zoomIn/zoomOut({ duration: reduced ? 0 : 160 })`; `IconButton` de
  32 px.
- Menú `⋯` «Acciones del mapa»: acción de captura de miniatura (§4.6). Es el
  único lugar donde se escribe algo desde el visor.

### 4.3 Panel de capas

- Cabecera `h3` + resumen «N de M capas visibles» (`aria-live` no; el resumen
  es estático y se actualiza con el render).
- Lista con scroll interno: `ul { overflow-y:auto; min-height:0; flex:1 }`.
- Cada fila: `Checkbox` con:
  - `label={layer.name}` (visible, sin duplicar «Mostrar»),
  - `hint={layerHint(kind, count)}` («Regiones · 12 elementos»),
  - `leading` decorativo: muestra de 12×12 px (`aria-hidden`) con el color de
    la capa y `outline:1px solid var(--border-strong)`,
  - `checked={visible}`; al cambiar, solo cambia la visibilidad del visor (no
    se guarda en el documento).
- El color de la muestra es una **marca**, no el único indicador: nombre, tipo
  y recuento siempre visibles; el estado lo comunica la casilla.
- Si una capa se oculta, la fila no añade insignia; la casilla y el resumen
  bastan.
- Con 64 capas, el panel desplaza en vertical; la cabecera y el resumen quedan
  fuera del scroll.
- Vacío: «Este mapa no tiene capas» / «Cuando llegue el editor de dibujo podrás
  añadir capas y elementos.» (sin botón).
- La visibilidad **no se persiste** en #153: al reabrir se aplica la
  visibilidad por defecto del documento. Se documenta en el manual y en el
  panel con una nota corta: «La visibilidad no se guarda.» (clave
  `maps.viewer.layersNote`).

### 4.4 Encuadre, cámara y tema

- Al cargar: si el documento trae `bounds`, `fitBounds(bounds, { padding:32,
  animate:false })`; si no, `fitBounds` de las features visibles; si no hay
  features, cámara neutra `center:[0,0], zoom:1.2` y placa de vacío.
- «Encuadrar»: bounds de las capas visibles; `easeTo({ duration: reduced ? 0 :
  160, essential:true })`.
- Rotación y pitch desactivados: `dragRotate:false`, `pitchWithRotate:false`,
  `touchPitch:false`, `map.keyboard.disableRotation()` y guarda de
  `Shift+flechas` si la versión no expone el método. `bearing` y `pitch`
  siempre 0.
- `renderWorldCopies:false`, `attributionControl:false`, sin glifos, sprites ni
  fuentes remotas. Fondo del estilo: `--surface-sunken` resuelto con
  `getComputedStyle`.
- Cambio de tema: `MutationObserver` sobre `data-theme`; se releen los tokens,
  se actualiza el fondo y el color de cada capa con
  `setPaintProperty`/`setLayoutProperty`; **no se recrea el mapa ni se mueve la
  cámara**.
- `preserveDrawingBuffer:false` en el mapa principal del visor. La única captura
  usa un mapa temporal con `preserveDrawingBuffer:true` (§4.6).

### 4.5 Estados del visor

| Estado | Composición | Acciones |
|---|---|---|
| Cargando | Placa `role="status"` «Preparando el mapa…», stage `aria-busy` | — |
| Listo con datos | Lienzo + capas | Volver, zoom, encuadrar, capas, guardar miniatura |
| Vacío (0 capas o 0 elementos) | Placa opaca con título y descripción; el panel muestra su vacío si no hay capas | Volver |
| Todas ocultas | Placa con «Todas las capas están ocultas» y **Mostrar todas las capas** | Mostrar todas |
| Capturando miniatura | Estado `role="status"` «Guardando la miniatura…»; disparador `⋯` deshabilitado; lienzo utilizable | — |
| Miniatura guardada | Toast «Miniatura actualizada.», estado limpio | — |
| Error de miniatura | Alerta inline `role="alert"` bajo la barra | Reintentar con la misma acción |
| Error de carga | Alerta `role="alert"` con reintento y volver | Reintentar / Volver |
| Mapa inexistente | Alerta con «Este mapa ya no existe» | Volver a los mapas |
| Documento inválido | Alerta con «El mapa no se puede mostrar» | Volver a los mapas |
| WebGL2 no disponible | Alerta con «Este equipo no puede mostrar el mapa» | Volver a comprobar / Volver |
| Error del motor / contexto perdido | Alerta con «No se pudo iniciar el visor» | Volver a intentarlo / Volver |
| Chunk fallido | Alerta «No se pudo cargar el visor» | Reintentar / Volver |

Ningún estado de error pinta el mensaje técnico crudo ni rutas; el detalle va
solo a `console.error`.

### 4.6 Captura de miniatura (acción explícita)

**Decisión:** la miniatura es una acción explícita del visor, no un efecto
automático de guardar. La issue #153 incluye la captura, la validación y el
almacenamiento del PNG como asset `kind:'map'`.

**Punto de entrada**

- Menú `⋯` de la barra del visor, con nombre accesible «Acciones del mapa» y
  tooltip «Acciones del mapa».
- Único ítem visible: **«Guardar miniatura con este encuadre»**.
- Deshabilitado cuando el visor no está listo (cargando o error) o cuando no
  hay elementos visibles. La placa del lienzo explica los dos casos; no se usa
  un tooltip en un ítem deshabilitado.
- Mientras captura: el disparador del menú queda `disabled` y `aria-busy`; se
  muestra `p.wc-map-viewer__thumbnail-status[role="status"]` con «Guardando la
  miniatura…». El lienzo sigue siendo navegable.
- Éxito: se limpia el estado y se anuncia con el toast global «Miniatura
  actualizada.». La lista mostrará la nueva imagen al volver (se recarga al
  montar).
- Error: `p.wc-map-viewer__thumbnail-status[role="alert"]` con «No se pudo
  guardar la miniatura. El mapa no ha cambiado.». Sin toast duplicado. La
  acción se puede reintentar.
- Navegar fuera del visor durante la captura no se bloquea; el resultado se
  ignora si el componente ya no está montado y el mapa temporal se destruye en
  `finally`.

**Mecanismo (obligatorio)**

1. Se toma una instantánea del estado visible: `center`, `zoom`,
   `bearing:0`, `pitch:0`, `style`, `document` y el conjunto de capas visibles.
2. Se crea un **mapa temporal de MapLibre** en un contenedor fuera de pantalla
   con tamaño de captura **960×540 px (16:9)**, `pixelRatio:1`,
   `interactive:false`, `attributionControl:false`,
   `renderWorldCopies:false`, `fadeDuration:0` y
   `canvasContextAttributes: { preserveDrawingBuffer: true }`. El contenedor
   debe tener layout (por ejemplo, `position:fixed; left:-10000px; width:960px;
   height:540px`), nunca `display:none`.
3. Se cargan las mismas fuentes y capas, con la misma visibilidad y el mismo
   fondo del tema activo.
4. Tras `load` e `idle` (más dos `requestAnimationFrame`), se captura con
   `canvas.toBlob('image/png')`. La captura no incluye placas, controles,
   anillos de foco ni selección.
5. Se destruye el mapa y el contenedor en `finally`; no se reutiliza ni se deja
   un contexto WebGL vivo.
6. Se envían los bytes por el canal nominativo `maps:setThumbnail` con
   `{ worldId, id, content: Uint8Array }`. No se envían rutas, data URLs ni
   base64.
7. El proceso principal valida la firma PNG, las dimensiones máximas y el
   tamaño, re-codifica con el pipeline de assets como `kind:'map'` y actualiza
   `thumbnail_asset_id`. Devuelve el resumen actualizado o un error tipado. No
   modifica el documento ni `revision`; si el servicio actualiza `updated_at`,
   la lista lo refleja al volver.
8. `preserveDrawingBuffer` queda **siempre en `false`** en el mapa principal
   del visor. No se recrea el mapa principal para capturar.

**Alternativa admitida:** si el implementador demuestra que el mapa temporal no
es viable en Electron con la CSP y el worker locales, puede crear el mapa
principal con `preserveDrawingBuffer:true` **solo en una sesión de captura**
previa a la apertura; nunca de forma permanente. Esta alternativa exige
evidencia en el task file y no puede degradar el arranque normal del visor.

**Tema y límites**

- La miniatura se captura con los colores del tema activo; es una imagen de
  datos y no se re-renderiza al cambiar de tema. Se enmarca con 1 px
  `--border` en la tarjeta.
- Si no hay elementos visibles no se genera una imagen vacía: la acción está
  deshabilitada y las placas explican por qué.
- La captura no se ejecuta automáticamente al crear ni al editar metadatos. Si
  se decide ofrecerla también en esos diálogos, será una acción explícita que
  reutilice `maps/capture.ts`; lo prohibido es generar miniaturas en cada
  guardado.

### 4.7 `MapMark` (marca procedural de mapa)

- Componente nuevo `src/renderer/components/maps/map-mark.tsx`, basado en
  `WorldMark` y en la función pura `worldMarkVariant` (FNV-1a del `id`); **no
  se duplica el hash**.
- Reutiliza la clase base `.wc-world-mark` con el modificador
  `.wc-world-mark--wide`:

```css
.wc-world-mark--wide {
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 16 / 9;
  border-radius: 0;
}
```

- `data-motif` y `data-tone` con las cuatro tramas × cuatro tonos existentes;
  `aria-hidden="true"`, sin texto, sin animación y determinista por `id`. En el
  futuro se puede renombrar la primitiva a «marca procedural»; en #153 no se
  toca para no invalidar pruebas.

---

## 5. Layout a 1024, 1280 y 1600 con rail expandido y plegado

Medidas reales del shell: rail 240/64 px, barra 56 px, padding del `main`
32/24/48 px (cómoda). Ancho útil = ventana − rail − 48.

| Ventana | Rail | Ancho útil | Tarjetas (mín. 17 rem) | Panel de capas | Lienzo |
|---|---:|---:|---:|---:|---:|
| 1024 | expandido | 736 | 2 × 360 | 240 | **480** |
| 1024 | plegado | 912 | 3 × 293 | 240 | 656 |
| 1280 | expandido | 992 | 3 × 320 | 280 | 696 |
| 1280 | plegado | 1168 | 4 × 280 | 280 | 872 |
| 1600 | expandido | 1312 | 4 × 316 | 280 | 1016 |
| 1600 | plegado | 1344 (tope 84 rem) | 4 × 324 | 280 | 1192 |

- Lista: `max-inline-size: 84rem` (como Fichas) para que las miniaturas no se
  estiren sin límite.
- Visor: `max-inline-size: 96rem`; a 1600 plegado el ancho útil es 1488 y no se
  recorta.
- **Ancho mínimo del lienzo: 480 px** a 1024 expandido. Es la razón de que el
  panel mida 240 px y no 280 a 1024. No se baja de ahí.
- El panel se comporta igual en los tres anchos: columna a la derecha, visible
  por defecto, plegable con «Capas»; solo cambia su ancho (240/280) y el lienzo
  disponible. **No hay drawer, ni overlay, ni patrón táctil.**
- Si la barra del visor envuelve por un nombre largo, las herramientas pasan a
  una segunda fila alineada a la derecha; el lienzo crece o encoge con el
  espacio restante. La página puede desplazar en vertical si el nombre extremo
  agota la altura; nunca en horizontal.
- A 1024, la cabecera de la lista (volver + crear) cabe en una fila; el
  recuento y la nota de papelera envuelven debajo.
- Reglas transversales: `min-width:0` en todos los hijos de flex/grid,
  `overflow-wrap:anywhere` en títulos, nombres sin espacios, rutas y
  descripciones, y `minmax(0,1fr)` en el body del visor. Sin
  `overflow-x:hidden` en `html`/`body`.

---

## 6. Tokens y temas

### 6.1 Roles usados (sin tokens nuevos globales)

| Uso | Token |
|---|---|
| Fondo de página y lista | `--bg` |
| Tarjeta, panel de capas | `--surface` |
| Tarjeta en hover / foco | `--surface-raised` |
| Pozo de miniatura, fondo del mapa | `--surface-sunken` |
| Placas sobre el lienzo, diálogos | `--surface-raised` |
| Texto principal, títulos | `--fg` |
| Metadatos, notas, ayuda | `--muted` |
| Divisores, borde de miniatura | `--border` |
| Marco interactivo del lienzo, borde de botón secundario, muestra de capa | `--border-strong` |
| Botón primario | `--accent` / `--accent-contrast` |
| Error y destructivo | `--danger` / `--danger-contrast` / `--danger-surface` |
| Foco | `--focus` (2 px + 2 px) |
| «Editar» deshabilitado | `--disabled-surface`, `--disabled-border`, `--disabled-text` (sin `opacity`) |
| Esqueletos | `--skeleton`, `--skeleton-pulse` |

### 6.2 Capa local de alias del mapa

Dentro de `.wc-map-viewer` y sin tocar `palette.css` ni `semantic.css`:

```css
.wc-map-viewer {
  --wc-map-bg: var(--surface-sunken);
  --wc-map-frame: var(--border-strong);
  --wc-map-region: var(--entity-moss);
  --wc-map-path: var(--entity-ochre);
  --wc-map-place: var(--entity-prussian);
}
```

- Sin overrides `[data-theme]`: los roles ya se resuelven por tema. Es la misma
  disciplina que el laboratorio, pero **sin importar** `maps-spike/*` ni su CSS.
- Colores de capa: **roles de una lista cerrada** (`moss`, `ochre`, `prussian`,
  `danger`), resueltos con `--entity-*`. No hex libres en el documento. Si el
  contrato de estilo v1 acaba admitiendo hex (decisión de ADR 0034), el visor
  añadirá un halo de 1 px en `--border-strong`/`--surface-raised` a cada trazo
  para garantizar 3:1; esto es un requisito, no una opción.
- El fondo del mapa no se guarda en el documento: es `--surface-sunken` del
  tema activo. La miniatura capturada hereda el tema del momento de la captura.

### 6.3 Contraste AA (parejas nuevas a añadir a §4.5 y al test de tokens)

| Pareja | Claro | Oscuro | Mínimo |
|---|---:|---:|---:|
| `--entity-moss` sobre `--surface-sunken` | 6,59:1 | 8,52:1 | 3:1 (marca) |
| `--entity-ochre` sobre `--surface-sunken` | 4,10:1 | 10,42:1 | 3:1 (marca) |
| `--entity-prussian` sobre `--surface-sunken` | 5,16:1 | 10,31:1 | 3:1 (marca) |
| `--focus` sobre `--surface-sunken` | 6,59:1 | 10,35:1 | 3:1 |
| `--fg` sobre `--surface-raised` (placas) | 15,19:1 | 13,82:1 | 4,5:1 |
| `--muted` sobre `--surface` (meta/tarjeta) | 5,34:1 | 7,15:1 | 4,5:1 |
| `--disabled-text` sobre `--disabled-surface` («Editar») | 4,72:1 | 7,74:1 | 4,5:1 |

- `--muted` sobre `--surface-sunken` (4,72:1 en Claro) **no se usa** en texto
  fino dentro del mapa; el panel es `--surface`.
- La miniatura es una imagen opaca; se enmarca con 1 px `--border` para
  separarse de `--surface` en ambos temas. No se aplica opacidad.
- La muestra de color lleva contorno `--border-strong`; el color no es el
  único indicador.

### 6.4 Matriz de temas

| Elemento | Claro | Oscuro |
|---|---|---|
| Lista | `--bg`, tarjetas `--surface` | `--bg`, tarjetas `--surface` |
| Miniatura / `MapMark` | pozo `--surface-sunken`; tramas `--entity-*` | igual, con pares oscuros |
| Visor | fondo `--surface-sunken`, marco `--border-strong` | idéntico por roles |
| Capas | color de la capa con su par `--entity-*` | igual |
| Placas y ayuda | `--surface-raised` + `--fg` | igual |
| Diálogos | `--surface-raised`, velo propio | igual |
| «Editar» previsto | `--disabled-*` | igual |
| Miniatura guardada | PNG del tema activo al capturar | PNG del tema activo al capturar |

---

## 7. Accesibilidad

### 7.1 Estructura y orden de tabulación

- **Lista:** landmarks `main` (shell) → cabecera → `h2` → rejilla `<ul>` →
  tarjetas. Orden de tabulación: «Volver al mundo» → «Crear mapa» → para cada
  tarjeta: «Abrir» → `⋯` → «Cargar más mapas». El DOM coincide con el orden
  visual.
- **Visor:** «Volver a los mapas» → zoom − → zoom + → encuadrar → «Capas» →
  «Acciones del mapa» → **lienzo** → casillas de capa → (fin). «Editar»
  deshabilitado no entra en el orden.
- `h1` de la barra = mundo; `h2` = «Mapas» o nombre del mapa; `h3` = tarjeta /
  «Capas»; `h4` en el vacío del panel. Sin saltos.

### 7.2 Lienzo

- Tras `load`, se configura `map.getCanvasContainer()`:
  - `role="application"`, `aria-label="Mapa «X»"`,
    `aria-describedby="wc-map-help"`, `tabIndex=0`,
    `aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight + - 0"`.
- Un **único** tab stop: no se pone `tabIndex` en el wrapper exterior si
  MapLibre ya lo pone en su contenedor; se verifica en QA.
- El texto visible `#wc-map-help` describe: mapa de solo lectura, flechas para
  mover, `+`/`-` para zoom, `0` para encuadrar y que funciona sin conexión.
- Las features no se exponen una a una (canvas). El equivalente accesible es la
  lista de capas con nombre, tipo y recuento, más la meta del mapa. Es un límite
  declarado, no un fallo silencioso.
- Foco visible:
  `.wc-map-viewer__canvas-frame:has(.maplibregl-canvas-container:focus-visible)
  { outline: 2px solid var(--focus); outline-offset: 2px; }`; el marco tiene
  2 px de `--surface-raised` alrededor para que el anillo nunca quede sobre
  color arbitrario del mapa. Fallback `:focus-within` si `:has` no se admite.

### 7.3 Panel de capas y avisos

- `aside` con `aria-labelledby`; casillas nativas con etiqueta visible y ayuda
  asociada.
- Al cambiar una capa, región oculta `#wc-map-announcer`
  (`aria-live="polite"`, `aria-atomic="true"`): «Capa «X» oculta. 2 de 3 capas
  visibles.». No se anuncia el zoom (evita ruido).
- Al pulsar «Mostrar todas las capas»: «Todas las capas visibles: 3 de 3.» y el
  foco pasa a la primera casilla.
- Captura de miniatura: el estado pendiente va en `role="status"`; el error en
  `role="alert"`; el éxito en el toast global (ya `role="status"`). Nunca se
  duplica el mismo mensaje en dos regiones vivas.
- Lista: una sola región viva para la paginación («Se han añadido 24 mapas.»).
  Los toasts ya son `role="status"` y `aria-live="polite"`; no se duplican
  anuncios.
- Diálogos: errores inline `role="alert"`; no se lanzan además como toast.
  Éxitos por toast.

### 7.4 Teclado

| Contexto | Tecla | Acción |
|---|---|---|
| Lista | `Tab`/`Shift+Tab` | Orden descrito |
| Menú `⋯` | Flechas, Inicio/Fin, `Enter`, `Escape` | Comportamiento existente del `Menu` |
| Diálogos | `Enter` en campos | Envía |
| Diálogos | `Escape` | Cierra si no está pendiente |
| Diálogo destructivo | `Tab` inicial | Cancelar |
| Visor | Flechas | Paneo (MapLibre) |
| Visor | `+` / `-` | Zoom (MapLibre) |
| Visor | `0` | Encuadrar (handler propio, solo con foco en el lienzo) |
| Visor | `Shift+flechas` | Sin efecto (rotación desactivada) |
| Visor | `Tab` | Sale del lienzo a la primera capa |

No se añaden atajos globales nuevos; `Ctrl+K` sigue igual y no actúa dentro de
un diálogo.

### 7.5 Movimiento

- `prefers-reduced-motion: reduce`: `easeTo`/`zoomTo` con `duration:0`,
  `fadeDuration:0` en MapLibre, sin pulso de esqueletos, sin transiciones de
  tema. La cámara cambia igual (instantánea).
- Sin animaciones en bucle ni parallax; la marca procedural es estática.

---

## 8. Estados de error

| Caso | Detección | UI |
|---|---|---|
| WebGL2 no disponible | sonda antes de crear el mapa | Alerta «Este equipo no puede mostrar el mapa»; la lista sigue usable; «Volver a comprobar» + «Volver a los mapas» |
| Error del motor en inicialización | excepción o `error` antes de `load` | Alerta «No se pudo iniciar el visor»; reintento (recrea el mapa) |
| Contexto WebGL perdido | `webglcontextlost` | Mismo estado de motor con reintento |
| Documento inválido | `MAP_DOCUMENT_INVALID` del contrato | Alerta «El mapa no se puede mostrar»; no se modifica nada |
| Carga fallida (IPC) | `!result.ok` | Alerta genérica con reintento y volver |
| Mapa inexistente | `data === null` / `MAP_NOT_FOUND` | Alerta «Este mapa ya no existe»; volver |
| Modo seguro | `SAFE_MODE` si el contrato lo expone; si no, error genérico | Copy específico: «Los mapas no están disponibles en modo seguro» + explicación; no se duplica el diálogo de arranque |
| Miniatura rota | `onError` de la imagen | `MapMark`; sin icono roto |
| Captura de miniatura fallida | error del mapa temporal o del canal | `role="alert"` «No se pudo guardar la miniatura. El mapa no ha cambiado.»; reintento |
| PNG inválido o demasiado grande | validación en el proceso principal | Mismo error de captura; el mapa no cambia |
| Sin conexión | No aplica | **No existe estado de red**: el visor no pide teselas, glifos ni sprites; funciona igual sin Internet |

- El chunk del visor puede fallar: alerta propia con «Reintentar» (recarga) y
  «Volver a los mapas».
- Nunca se muestra `error.message`, una ruta ni un JSON crudo.
- El modo seguro no se inventa como banner global: el proceso principal ya
  muestra su diálogo de recuperación; la vista de mapas solo refleja que la API
  no responde.

---

## 9. Microcopy (claves propuestas)

Namespace nuevo `messages.maps`; no se reutiliza `mapsSpike` (laboratorio). Las
claves con `{count}` usan plurales ICU existentes; los números y fechas se
formatean con `Intl`.

```ts
maps: {
  relativeUpdated: (relative: string) => `Actualizado ${relative}`,

  list: {
    title: 'Mapas',
    lead: 'Los mapas reúnen las regiones, los caminos y los lugares de este mundo. Ábrelos para consultarlos y cambia sus capas visibles.',
    backToWorld: 'Volver al mundo',
    create: 'Crear mapa',
    count: { one: '{count} mapa', other: '{count} mapas' },
    countAtLeast: (count: string) => `${count} o más mapas`,
    trashNote: 'Los mapas que borres se guardan en la Papelera y puedes recuperarlos desde allí.',
    loading: 'Cargando los mapas…',
    emptyTitle: 'Todavía no hay mapas',
    emptyDescription: 'Crea un mapa para reunir las regiones, los caminos y los lugares de este mundo. El editor de dibujo llegará en una próxima versión.',
    errorTitle: 'No se pudieron cargar los mapas',
    errorDescription: 'La aplicación no pudo leer los mapas de este mundo. Vuelve a intentarlo; tus datos siguen guardados en este equipo.',
    retry: 'Volver a intentar',
    loadMore: 'Cargar más mapas',
    loadMoreError: 'No se pudieron cargar más mapas. Vuelve a intentarlo.',
    loadedMore: { one: 'Se ha añadido {count} mapa.', other: 'Se han añadido {count} mapas.' },
  },

  card: {
    open: 'Abrir',
    openNamed: (name: string) => `Abrir «${name}»`,
    actionsNamed: (name: string) => `Acciones de «${name}»`,
    edit: 'Editar datos',
    duplicate: 'Duplicar',
    delete: 'Eliminar',
    noDescription: 'Sin descripción.',
    layers: { one: '{count} capa', other: '{count} capas' },
    layersNone: 'Sin capas',
    features: { one: '{count} elemento', other: '{count} elementos' },
    featuresNone: 'Sin elementos',
  },

  form: {
    createTitle: 'Crear mapa',
    editTitle: 'Editar datos del mapa',
    lead: 'Ponle un nombre para reconocerlo en la lista. Podrás cambiar estos datos cuando quieras.',
    nameLabel: 'Nombre',
    namePlaceholder: 'Por ejemplo, «Costa norte»',
    nameRequired: 'Escribe un nombre para el mapa.',
    nameTooLong: 'El nombre no puede superar los 120 caracteres.',
    nameTaken: 'Ya hay un mapa con ese nombre en este mundo.',
    descriptionLabel: 'Descripción',
    descriptionPlaceholder: 'Para qué sirve este mapa, qué región cubre…',
    descriptionHint: 'Opcional. Hasta 1.000 caracteres.',
    descriptionTooLong: 'La descripción no puede superar los 1.000 caracteres.',
    counter: (count: string, max: string) => `${count} / ${max} caracteres`,
    createSubmit: 'Crear mapa',
    editSubmit: 'Guardar cambios',
    cancel: 'Cancelar',
    createPending: 'Creando el mapa…',
    editPending: 'Guardando los cambios…',
    createError: 'No se pudo crear el mapa. Inténtalo de nuevo.',
    editError: 'No se pudieron guardar los cambios. Inténtalo de nuevo.',
    created: (name: string) => `Se ha creado «${name}».`,
    updated: (name: string) => `Se han guardado los cambios de «${name}».`,
  },

  duplicate: {
    title: (name: string) => `Duplicar «${name}»`,
    body: 'Se copiarán el nombre, la descripción, las capas y los elementos del mapa. La copia será independiente: los cambios en uno no afectarán al otro.',
    nameLabel: 'Nombre del nuevo mapa',
    defaultName: (name: string) => `Copia de ${name}`,
    submit: 'Duplicar mapa',
    cancel: 'Cancelar',
    pending: 'Duplicando el mapa…',
    error: 'No se pudo duplicar el mapa. Inténtalo de nuevo.',
    duplicated: (name: string) => `Se ha creado «${name}».`,
  },

  delete: {
    title: (name: string) => `Eliminar «${name}»`,
    body: 'El mapa se moverá a la Papelera con sus capas y elementos. Podrás recuperarlo desde allí; nada se borra de forma definitiva hasta que vacíes la papelera.',
    submit: 'Mover a la papelera',
    cancel: 'Cancelar',
    pending: 'Moviendo el mapa a la papelera…',
    error: 'No se pudo mover el mapa a la papelera. Inténtalo de nuevo.',
    deleted: (name: string) => `Se ha movido «${name}» a la papelera.`,
  },

  viewer: {
    back: 'Volver a los mapas',
    loading: 'Preparando el mapa…',
    canvasLabel: (name: string) => `Mapa «${name}»`,
    help: 'Mapa de solo lectura. Flechas: mover. Más y menos: acercar y alejar. 0: encuadrar. Funciona sin conexión.',
    plannedEdit: 'Editar',
    plannedBadge: 'Previsto',
    plannedHint: 'El editor de dibujo llegará en una próxima versión. Este mapa es de solo lectura.',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    fit: 'Encuadrar el mapa',
    layersToggle: 'Capas',
    status: (zoom: string) => `Zoom ${zoom} · norte arriba`,
    layersTitle: 'Capas',
    layerSummary: (visible: string, total: string) => `${visible} de ${total} capas visibles`,
    layersNote: 'La visibilidad no se guarda.',
    layerHint: (kind: string, count: string) => `${kind} · ${count}`,
    layerKind: { region: 'Regiones', path: 'Caminos', place: 'Lugares' },
    layersEmptyTitle: 'Este mapa no tiene capas',
    layersEmptyDescription: 'Cuando llegue el editor de dibujo podrás añadir capas y elementos.',
    emptyTitle: 'Este mapa todavía no tiene elementos',
    emptyDescription: 'El mapa está creado y guardado. El editor de dibujo llegará en una próxima versión.',
    allHiddenTitle: 'Todas las capas están ocultas',
    allHiddenDescription: 'Activa alguna capa en el panel de capas para ver el mapa.',
    showAllLayers: 'Mostrar todas las capas',
    errorTitle: 'No se pudo cargar el mapa',
    errorDescription: 'La aplicación no pudo leer este mapa. Vuelve a intentarlo; los datos siguen guardados en este equipo.',
    retry: 'Volver a intentar',
    backToMaps: 'Volver a los mapas',
    notFoundTitle: 'Este mapa ya no existe',
    notFoundDescription: 'Puede que se haya eliminado o que su mundo ya no esté disponible. Vuelve a la lista de mapas.',
    invalidTitle: 'El mapa no se puede mostrar',
    invalidDescription: 'El documento guardado no tiene un formato válido. No se ha modificado nada.',
    webglTitle: 'Este equipo no puede mostrar el mapa',
    webglDescription: 'El visor necesita WebGL 2 y no está disponible en esta sesión. El mapa y sus datos están guardados.',
    recheck: 'Volver a comprobar',
    engineTitle: 'No se pudo iniciar el visor',
    engineDescription: 'El motor del mapa no se pudo iniciar en esta ventana. El mapa y sus datos están guardados.',
    chunkTitle: 'No se pudo cargar el visor',
    chunkDescription: 'El código del visor no se pudo cargar del paquete local. Reintenta o vuelve a la lista de mapas.',
    chunkRetry: 'Reintentar',
    thumbnail: {
      menuLabel: 'Acciones del mapa',
      action: 'Guardar miniatura con este encuadre',
      pending: 'Guardando la miniatura…',
      success: 'Miniatura actualizada.',
      error: 'No se pudo guardar la miniatura. El mapa no ha cambiado.',
    },
    announcedLayerShown: (name: string, visible: string, total: string) =>
      `Capa «${name}» visible. ${visible} de ${total} capas visibles.`,
    announcedLayerHidden: (name: string, visible: string, total: string) =>
      `Capa «${name}» oculta. ${visible} de ${total} capas visibles.`,
    announcedAllShown: (total: string) => `Todas las capas visibles: ${total} de ${total}.`,
    announcedFit: 'Vista encuadrada.',
  },

  safeMode: {
    title: 'Los mapas no están disponibles en modo seguro',
    description: 'La aplicación ha arrancado en modo seguro para proteger tus datos. Reinicia la aplicación o restaura una copia desde el aviso de inicio.',
  },
},
```

Deltas fuera de `maps`:

```ts
shell.views.maps = 'Mapas';
shell.views.map = 'Mapa';

search.lead = 'Encuentra mundos, fichas, mapas y relaciones por su título, su contenido, sus alias o sus notas. Todo se consulta en este equipo, sin conexión.';
search.kinds.map = 'Mapas';

trash.lead = 'Aquí aparecen los mundos, las fichas, los mapas y los tipos personalizados que has borrado. Puedes restaurarlos a su contexto original o eliminarlos definitivamente con una copia de seguridad previa.';
trash.groups.maps = {
  title: 'Mapas',
  empty: 'No hay mapas en la papelera.',
  loadError: 'No se pudieron cargar los mapas de la papelera.',
};
trash.empty.description = 'Los mundos, las fichas, los mapas y los tipos personalizados que borres aparecerán aquí para poder recuperarlos.';
trash.row.mapOrigin = (world: string) => `Mundo: ${world}`;
trash.purgeDialog.bodyMap = 'Se eliminará este mapa, sus capas y sus elementos, y su miniatura.';
trash.emptyDialog.maps = { one: '{count} mapa', other: '{count} mapas' };
```

Ningún componente escribe cadenas visibles: todo sale de `maps.*`, `trash.*`,
`search.*` o `shell.*`.

---

## 10. Fuera de alcance (#154/#155) y marca de «previsto»

- **#154 (editor de dibujo):** herramientas, edición de vértices y guardado con
  `baseRevision`. El botón «Editar» se habilitará entonces y llevará al editor.
  Hasta entonces: **un solo** control previsto, deshabilitado, con insignia
  «Previsto» y hint visible. No hay menú contextual de dibujo, ni botones de
  herramientas, ni pestañas fantasma. La captura explícita del visor ya existe
  en #153; #154 podrá reutilizar el mismo módulo si decide ofrecer otra acción
  de captura, pero **la miniatura no se genera automáticamente en cada
  guardado**.
- **#155 (avanzado):** etiquetas, snap, medida, escala, leyenda de símbolos,
  fondo raster, filtros de capas. **No se añaden controles deshabilitados de
  estas funciones**; solo la nota del manual y el diseño. La «leyenda» de #153
  es la lista de capas con muestra, nombre y recuento, no una leyenda
  cartográfica de símbolos.
- **#82:** marcadores y vínculos mapa-ficha. Sin UI.
- **`maps-spike`:** sigue siendo interno; no se enlaza, no se menciona en la
  interfaz ni en el manual y el producto **no importa** sus módulos ni su CSS.
- El manual marca el editor y las funciones de #155 como **previstas**, nunca
  como disponibles.

---

## 11. Piezas nuevas, reutilizadas y extensiones mínimas

| Pieza | Estado | Base |
|---|---|---|
| `pages/maps-page.tsx` | Nuevo | `EntitiesPage` (estados, cabecera) + rejilla de `WorldsPage` |
| `components/maps/map-card.tsx` | Nuevo | `WorldCard` + media de `EntityCard` |
| `components/maps/map-mark.tsx` | Nuevo | `WorldMark` + `worldMarkVariant` (sin duplicar hash) |
| `components/maps/map-form-dialog.tsx` | Nuevo | `WorldFormDialog` simplificado + `TextField`/`TextAreaField` |
| `components/maps/map-duplicate-dialog.tsx` | Nuevo | `WorldDuplicateDialog` |
| Eliminar | Reutilizado | `WorldConfirmDialog` (genérico; deuda de nombre) |
| `components/maps/map-layers-panel.tsx` | Nuevo | `Panel` + `Checkbox` |
| `pages/map-viewer-page.tsx` | Nuevo | Cabecera de `WorldPage` + workbench del spike (sin Terra Draw) |
| `hooks/use-map-viewer.ts` | Nuevo | `useSpikeMap` recortado: MapLibre, worker local, tema, cámara, capas (sin dibujo, sin métricas) |
| `maps/capture.ts` | Nuevo | Mapa temporal MapLibre con `preserveDrawingBuffer:true`, constructor de fuentes/capas compartido con el visor y captura `toBlob` |
| `maps/style.ts`, `maps/webgl.ts` | Nuevos | Patrón de `palette.ts` y `webgl.ts` del spike, **copiado**, no importado |
| `styles/maps.css` | Nuevo | `components.css` + patrones de `maps-spike.css` |
| `Checkbox` | Extensión | Nuevo prop opcional `leading?: ReactNode` (muestra decorativa antes de la casilla) |
| `Panel` | Extensión | Nuevo prop opcional `as?: 'section' \| 'aside'` (por defecto `section`) |
| `SearchKindIcon` | Extensión | Rama `map` con glifo de mapa plegado |
| `TrashRow` / `TrashPage` / contratos | Extensión | Grupo `maps`, icono, origen, copia y contadores |
| `WorldModuleNav` | Extensión | «Mapas» deja de ser previsto; `onOpenMaps` |
| `App` / `AppShell` / preferencias | Extensión | `maps`/`map`, `selectedMapId`, lazy + boundary |
| `maps:setThumbnail` (IPC) | Nuevo | Contrato tipado en `src/shared/contracts/maps.ts`, esquema Zod en main, preload nominativo |

Las dos extensiones de primitivas van con pruebas de componentes y no cambian
ninguna llamada existente.

---

## 12. Decisiones

1. **Sin ítem de Mapas en el rail.** Mapas es un módulo del mundo; el rail no
   cambia.
2. **Título de barra = mundo** en `maps` y `map`; el nombre del mapa vive en el
   `h2` de la página, como en la ficha.
3. **Miniatura: captura explícita en #153.** El visor ofrece `⋯` → «Guardar
   miniatura con este encuadre». La captura usa un **mapa temporal** de
   MapLibre con `preserveDrawingBuffer:true`, tamaño 960×540 (16:9), las capas
   visibles y el tema activo; el proceso principal valida la firma PNG, el
   tamaño y las dimensiones, re-codifica el asset como `kind:'map'` y actualiza
   `thumbnail_asset_id` mediante `maps:setThumbnail`. El mapa principal del
   visor mantiene `preserveDrawingBuffer:false`. **No se genera
   automáticamente en cada guardado** ni al crear/editar metadatos; si en el
   futuro se añade otra captura, será una acción explícita. La tarjeta cae en
   `MapMark` mientras no haya miniatura.
4. **Visibilidad de capas de sesión.** No se persiste ni modifica el documento;
   se reinicia al abrir. Se documenta en el panel y en el manual.
5. **Panel de capas en columna, 240 px a 1024 y 280 px a ≥1280.** Sin drawer ni
   overlay; el lienzo nunca baja de 480 px a 1024 expandido.
6. **«Editar» previsto como botón deshabilitado + insignia + hint visible**, no
   como tooltip. Es el único control previsto de la pantalla, además de la nota
   del manual.
7. **Colores de capa como roles cerrados** (`moss`, `ochre`, `prussian`,
   `danger`) resueltos con `--entity-*`; sin hex libres. Si el estilo v1 admite
   hex, se exige halo de contraste.
8. **«Editar datos» ≠ «Editar».** Metadatos en el menú de la tarjeta; dibujo, en
   el visor y previsto. Evita prometer el editor.
9. **Diálogos desde el menú devuelven el foco a «Abrir» de la tarjeta**, no al
   ítem transitorio del menú.
10. **`recentLocation` baja a mundo** al abrir Mapas o un mapa; no se añade el
    mapa a «Continuar» en #153 (queda para #155).
11. **Modo seguro sin banner nuevo:** se usa el diálogo de arranque y, si el
    contrato expone `SAFE_MODE`, el copy específico; si no, error genérico.
12. **Contrato guardado como `docs/diseno/mapas-issue-153.md`** y referenciado
    desde el task file (`agents.ui`) y el ADR 0034.

---

## 13. Hallazgos y riesgos

- **[ALTO] `src/shared/maps/style.ts` (previsto)** — Si el estilo v1 guarda hex
  libres, un color oscuro puede quedar invisible sobre `--surface-sunken` en
  Oscuro y uno claro en Claro; incumple 3:1 gráfico. — Usar la lista cerrada de
  roles `moss/ochre/prussian/danger` resueltos con `--entity-*`; si se admiten
  hex, añadir halo de 1 px `--border-strong` y probar ambos temas.
- **[ALTO] `pages/map-viewer-page.tsx` (previsto)** — Texto o controles
  directamente sobre el lienzo pueden quedar ilegibles sobre cualquier color
  del mapa. — Todas las placas, ayudas y controles van sobre `--surface-raised`
  opaco; el texto del estado vive bajo el lienzo, no encima.
- **[ALTO] `maps/capture.ts` (previsto)** — Activar `preserveDrawingBuffer` en
  el mapa principal degrada el visor y no se puede cambiar después de crear el
  contexto. — Mapa temporal dedicado con `true` y el principal siempre con
  `false`; destruir el temporal en `finally` y probar capturas repetidas sin
  fugas de contexto.
- **[MEDIO] `styles/maps.css` (previsto)** — A 1024 con panel de 280 px el
  lienzo cae a 440 px y el paneo se vuelve incómodo. — Panel de 240 px por
  debajo de 1280 y lienzo mínimo de 480 px; probar a 1024 expandido.
- **[MEDIO] `hooks/use-map-viewer.ts` (previsto)** — MapLibre puede seguir
  rotando con `Shift+flechas` aunque `dragRotate` esté desactivado. —
  `map.keyboard.disableRotation()` y guarda de `Shift+flechas`; comprobar que
  `bearing`/`pitch` siguen en 0.
- **[MEDIO] `pages/map-viewer-page.tsx` (previsto)** — Un nombre de 120
  caracteres sin espacios puede empujar la barra a tres filas y reducir el
  lienzo a 1024×700. — `overflow-wrap:anywhere`, sin truncado, y presupuesto
  vertical elástico; probar con `font-scale: large` y densidad compacta.
- **[MEDIO] `components/maps/map-layers-panel.tsx` (previsto)** — Con 64 capas
  el recorrido de tabulación es largo y el panel puede desbordar. — Scroll
  interno con `min-height:0`, cabecera/resumen fuera del scroll y recuento
  visible; filtro de capas queda para #155.
- **[MEDIO] Canvas accesible** — Las features no se pueden enumerar en el DOM;
  el lector de pantalla solo recibe capas y recuentos. — Declararlo como límite
  en el manual y en el contrato; ofrecer la lista de capas como representación
  textual y `role="application"` con instrucciones.
- **[MEDIO] Miniatura dependiente del tema** — Se captura con los colores del
  tema activo y no se re-renderiza al cambiar de tema. — Marco de 1 px
  `--border`, sin opacidad; documentar que es una imagen de datos.
- **[MEDIO] `WorldConfirmDialog` reutilizado para eliminar mapas** — El nombre
  del componente sugiere mundo y confunde el mantenimiento. — Reutilizarlo en
  #153 con copy de mapa y registrar la deuda para renombrarlo a `ConfirmDialog`
  en una tarea interna.
- **[BAJO] `lib/world-mark.ts` + `MapMark`** — La marca de mapa reutiliza
  clases y la función de mundo; el nombre puede inducir a error. — Documentar
  que la función es genérica por `id` y valorar el renombrado a «marca
  procedural» fuera de #153.
- **[BAJO] `components.css` (`.wc-world-mark--wide`)** — El modificador debe
  definirse sin alterar el sello 1:1 de mundo. — Añadir solo el modificador y
  una prueba que compruebe el `aspect-ratio` y que la marca de mundo sigue 1:1.
- **[BAJO] Preferencias** — `lastView` puede ser `maps`/`map` sin id de mapa; no
  navega, pero un futuro «restaurar vista» no podría abrir el mapa concreto. —
  Mantener `lastView` como metadato y dejar la persistencia del mapa para #155;
  añadir la comprobación en el test de preferencias.
- **[BAJO] Toasts y diálogos** — Un error de guardado podría anunciarse dos
  veces si se usa toast + `role="alert"`. — Errores de diálogo y de captura
  solo inline; toast solo para éxitos y operaciones de lista.

---

## 14. Delta documental

### 14.1 Manual de usuario

- Sección de módulos del mundo: **Mapas** deja de ser «Previsto» y navega; la
  nota al pie sigue aplicando a Manuscrito y Grafo.
- Sección «Mapas (previsto)» pasa a **Mapas** e incluye: lista, crear, editar
  datos, duplicar, eliminar, restaurar desde Papelera, visor con pan/zoom,
  encuadrar, capas, teclado, funcionamiento sin conexión y **guardar
  miniatura** con el menú `⋯` del visor.
- Se explica que **el editor de dibujo está previsto** y que #153 es de solo
  lectura.
- Papelera: se añade el grupo «Mapas» y su restauración/purga.
- Búsqueda: encuentra mapas por nombre y descripción y los abre.
- Anexo de estados: «Mapas | Implementada (visor de solo lectura); editor
  previsto».
- Revisar todas las apariciones de «todavía no hay mapas» y de «Mapas,
  Manuscrito y Grafo» para que ninguna contradiga el estado real.

### 14.2 Sistema de diseño

- Nueva sección §10.10 «Mapas» con el resumen de este contrato.
- Tabla §9: filas de **tarjeta de mapa**, **visor de mapa** y **panel de
  capas**.
- §4.5: añadir las parejas de contraste de §6.3.
- §17: fila de estado de #153 y nota de que el editor sigue previsto.

---

## 15. Verificación

La implementación no se cierra sin evidenciar esta tabla en el task file. Las
pruebas se ejecutan sobre el build real de Electron, con datos locales y sin
red.

### 15.1 Ventana y contenido largo

| Comprobación | Evidencia esperada |
|---|---|
| 1024, 1280 y 1600 px × rail expandido/plegado en lista y visor | `document.documentElement.scrollWidth <= window.innerWidth`; capturas |
| Nombre de mapa de 120 caracteres sin espacios | Sin desbordamiento en tarjeta, diálogo, `h2` del visor y migas |
| Descripción de 1.000 caracteres y 64 capas | Tarjeta con 2 líneas y texto completo en el DOM/`title`; panel con scroll interno |
| 500 elementos | Visor usable; sin scroll horizontal de página |
| Densidad compacta y `font-scale: large` a 1024×700 | Barra envuelve, lienzo ≥ 480 px, página sin scroll horizontal |

### 15.2 Temas y contraste

| Comprobación | Evidencia esperada |
|---|---|
| Lista, diálogos, visor y papelera en Claro y Oscuro | Capturas de los estados alcanzables |
| Parejas de §6.3 | Test de tokens actualizado con los ratios |
| Cambio de tema con el visor abierto | El fondo y las capas cambian; la cámara no se mueve; el mapa no se recrea |
| `MapMark` y miniaturas | Marca legible en ambos temas; miniatura enmarcada con `--border` |

### 15.3 Accesibilidad

| Comprobación | Evidencia esperada |
|---|---|
| axe WCAG 2.1 AA en lista (cargando/vacía/error/llena) y visor (listo/vacío/todo oculto/error) | Sin violaciones críticas ni graves |
| Orden de tabulación, foco visible y retorno tras diálogos | Guion de teclado de §7.4 y §3.5 |
| Lienzo: un solo tab stop, `role="application"`, `aria-describedby` y `0` | Prueba E2E de teclado |
| `aria-live` de paginación, capas y captura | Un solo anuncio por cambio; errores de captura en `role="alert"` |
| `prefers-reduced-motion: reduce` | `fit`/zoom instantáneos, esqueletos sin pulso y sin transiciones |

### 15.4 Miniatura (bloqueante de #153)

| Comprobación | Evidencia esperada |
|---|---|
| Unidad: plan de captura | 960×540 (16:9), cámara y capas visibles, sin UI, `bearing`/`pitch` a 0 |
| Unidad: validación PNG en main | Se rechazan firma inválida, tamaño excesivo y dimensiones fuera de rango; no se escribe nada |
| Unidad: opciones del mapa | El mapa principal del visor usa `preserveDrawingBuffer:false`; solo el temporal usa `true` |
| Componente | `⋯` visible, deshabilitado sin elementos visibles, `pending` en `role="status"`, error inline y reintento |
| Integración | `maps:setThumbnail` actualiza `thumbnail_asset_id`, crea el asset `kind:'map'` y **no** toca `document` ni `revision`; el resto de mapas no cambia |
| Preservación | Capturar, reiniciar la app y comprobar que la miniatura sigue; exportar/importar conserva el asset |
| E2E | Abrir mapa → `⋯` → capturar → toast «Miniatura actualizada.» → volver a la lista → la tarjeta muestra la nueva imagen |
| Repetición | Cinco capturas seguidas sin fugas de contexto WebGL ni contenedores huérfanos |
| Temas | Captura en Claro y en Oscuro; la imagen resultante es válida y visible en la tarjeta |
| Fallo | Sin WebGL, sin elementos visibles o error del canal: estado de error honesto y mapa intacto |
| Seguridad | El renderer no envía rutas ni base64; el canal valida con Zod y en modo seguro queda inerte |

### 15.5 Flujo funcional

| Comprobación | Evidencia esperada |
|---|---|
| Crear, editar, duplicar y eliminar; foco y toasts | E2E y pruebas de componente |
| Papelera: grupo Mapas, restaurar, purgar y bloqueo por mundo en papelera | E2E con copia `pre-purge` verificada |
| Búsqueda por nombre y descripción; abrir el resultado | E2E con apertura del mundo y del mapa |
| Sin red | El visor y la lista funcionan; ninguna petición remota |
| Manual y sistema de diseño | Delta de §14 aplicado y enlaces resueltos |

### 15.6 Evidencia de la implementación (2026-11-28)

| Comprobación | Resultado |
|---|---|
| Contrato de lista, diálogos y tarjeta | Implementado con `MapCard`, `MapFormDialog`, `MapDuplicateDialog` y `WorldConfirmDialog` reutilizado; foco diferido a **Abrir** y estados de carga, vacío, error y paginación. |
| Visor de solo lectura | Implementado con `use-map-viewer.ts`, `map-viewer-page.tsx` y `map-viewer-view.tsx`; MapLibre se carga con `lazy()`, worker local y sin teselas, glifos ni sprites remotos. |
| Panel de capas | Implementado con `aside`, casillas, muestra decorativa, resumen y nota de que la visibilidad no se guarda; se pliega con `[hidden]` y el lienzo crece. |
| «Editar» previsto | Botón deshabilitado, insignia **Previsto** y ayuda visible; no entra en el orden de tabulación. No hay controles de #155 ni de #82. |
| Captura de miniatura | Acción explícita del menú `⋯`, PNG 960×540 del tema activo, validación en main y asset `kind: 'map'`; sin generación automática. |
| Ventana y contenido largo | E2E a 1024/1280/1600 px con nombre de 120 caracteres y descripción de 1.000; sin scroll horizontal de página. |
| Temas y contraste | Ambos temas en lista, diálogos, visor y papelera; parejas de §6.3 en el test de tokens; cambio de tema sin recrear el mapa. |
| Accesibilidad | axe sin violaciones críticas ni graves en lista y visor; teclado del lienzo, capas, botones y diálogos; `prefers-reduced-motion` respetado. |
| Pruebas | 909 unitarias (5 omitidas), 335 de componentes, 291 de integración (1 omitida); E2E de mapas 7/7, papelera 2/2, transferencia 1/1, búsqueda 2/2 y accesibilidad 7/7. Typecheck, lint, build, `verify:build` y `db:check` en verde. |
| Residuales aceptados | Flake preexistente de `worlds.spec.ts`, axe de error de lista sin `color-contrast` en jsdom, capturas locales que `pnpm clean` elimina y miniaturas antiguas que el planificador de huérfanos puede limpiar. |

Las capturas locales están en `test-results/qa-153/` y no se versionan. La
evidencia funcional y de seguridad completa vive en
[`tasks/task-issue-153.json`](../../tasks/task-issue-153.json).
