# ADR 0035 — Documento y estilo de mapa v2: bloqueo y estilo por capa

- **Estado:** aceptado
- **Fecha de la decisión:** 2026-11-28
- **Fecha del documento:** 2026-11-29
- **Issue:** #154 (`M2-02b`)
- **Decisiones del registro:** D-059
- **Decisores:** usuario / agentes
- **Supersede:** —
- **Relacionados:** ADR 0008, ADR 0033, ADR 0034

## Contexto

El [ADR 0034](0034-editor-mapas-m2-02.md) fijó el documento `world-craft-map`
**v1** y el estilo `world-craft-map-style` **v1** para el visor de solo lectura de
#153. Ese contrato cubría capas ordenadas, features planas y colores nulos
resueltos por tokens del tema, pero no tenía dónde guardar dos cosas que el
editor base de #154 necesita:

- el **bloqueo de una capa**, que impide editarla sin ocultarla;
- un **estilo por capa**, porque en el visor todas las capas de la misma familia
  compartían apariencia.

Además, el tipo de capa de los puntos se llamaba `place`. El editor necesita un
vocabulario estable y alineado con la geometría (`region`, `path`, `point`) para
que las herramientas, el render y la importación hablen el mismo idioma.

La duda era dónde vive el estilo por capa. Si vive en un JSON aparte, hay que
sincronizar dos documentos, limpiar claves huérfanas al borrar capas y decidir
qué pasa al duplicar o transferir. Si vive en la propia capa, duplicar, remapear
y exportar lo conservan sin trabajo extra. El coste de cambiar la forma del
documento es una versión nueva y una migración de lectura.

## Decisión

1. **El documento pasa a `world-craft-map` v2.** Cada capa declara:

   ```json
   {
     "id": "regions",
     "name": "Regiones",
     "kind": "region",
     "visible": true,
     "locked": false,
     "style": {
       "fill": null,
       "stroke": null,
       "width": null,
       "opacity": null
     }
   }
   ```

   - `kind` usa `region`, `path` y `point`. El valor `place` de v1 pasa a
     `point`; «Lugares» se mantiene como etiqueta visible.
   - `locked` es un booleano obligatorio. Una capa bloqueada se pinta y se puede
     consultar, pero no editar.
   - `style` es el estilo **de la capa**: `fill` y `stroke` son roles cerrados
     (`moss`, `ochre`, `prussian`, `danger`) o `null`; `width` es un número entre
     0,5 y 8 o `null`; `opacity` está entre 0 y 1 o es `null`. Un `null` hereda
     del estilo de su familia y, si la familia también es `null`, del rol por
     defecto del tipo. Nunca se guarda un color hexadecimal.
   - Las features no cambian: `id`, `layerId`, `geometry` y `properties` planas,
     con solo `Point`, `LineString` y `Polygon`.
   - `visible` sigue en la capa y **se persiste** (decisión de #154): ocultar o
     mostrar es una operación con historial y autoguardado, no un estado de
     sesión como en #153.

2. **El estilo pasa a `world-craft-map-style` v2.** Cada familia (`region`,
   `path`, `point`) guarda `{ fill, stroke, width, opacity }`. La lectura de v1
   se migra en memoria: `color` alimenta `fill` y `stroke`, `strokeWidth` pasa a
   `width`, `place` pasa a `point` y `background` sigue siendo `null` porque el
   fondo pertenece al tema. La escritura serializa siempre v2.

3. **La migración es de lectura y no toca SQLite.** `parseMapDocument` y
   `parseMapDocumentJson` aceptan v1 y v2 y devuelven siempre v2;
   `validateMapDocument` solo acepta v2 para escribir. Un documento v1 se migra
   al leerlo y **no se reescribe en silencio**: la fila cambia cuando el usuario
   guarda desde el editor. La migración `0010_maps` **no cambia** y la tabla
   `maps` conserva sus columnas, índices y `CHECK`; no hay una migración `0011`
   para este cambio. Una versión 3 o superior devuelve
   `MAP_DOCUMENT_UNSUPPORTED_VERSION`: la pantalla cae en el estado **`invalid`**
   (`data-editor-mode="invalid"`), muestra el aviso de mapa no compatible y **no
   se monta el editor**. No se ofrece una vista de consulta en #154; esa
   posibilidad queda **fuera de alcance** y exigiría una issue propia. Los datos
   no se tocan ni se migran hacia delante.

4. **Transferencia, duplicado y exportación conservan la apariencia.**

   - La transferencia v3 acepta documentos y estilos v1 o v2 y los normaliza a
     v2; el paquete que se escribe usa v2. Los paquetes v1 y v2 se siguen
     leyendo.
   - `remapMapDocument` cambia los IDs de capas y features y conserva `kind`,
     `visible`, `locked`, `style`, geometrías y propiedades. Duplicar un mapa o
     importar un mundo no pierde el bloqueo ni la apariencia.
   - La exportación GeoJSON no guarda colores ni grosores: es datos vectoriales.
     El SVG y el PNG resuelven el estilo efectivo de cada capa con el tema
     activo, igual que el lienzo.

5. **Compatibilidad hacia atrás en lectura, no hacia delante.** Una versión de
   World Craft anterior a #154 solo entiende v1. Si abre una base con un
   documento v2, **los datos no se borran ni se convierten**: el mapa no se
   muestra y la aplicación informa de que no puede abrirlo. Volver a una versión
   con soporte v2 lo recupera intacto. Esta limitación se documenta en el manual
   y en el formato portable.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| **Estilo por capa en un JSON aparte, con clave `layerId`** | Duplica la fuente de verdad: borrar una capa deja claves huérfanas, duplicar exige copiar y remapear el segundo JSON y transferir obliga a sincronizar dos documentos. El estilo dentro de la capa viaja y se remapea con ella sin trabajo extra. |
| **Estilo por tipo de geometría e `id` estable en el JSON de estilo** | Mezcla identidad y apariencia, y una capa nueva reutilizaría el estilo de otra por coincidencia de ID. Además, el estilo por tipo ya existe como herencia y no hacía falta ampliarlo con IDs. |
| **Mantener `place` y añadir un alias `point`** | Dos nombres para el mismo tipo complican las herramientas, la importación y las pruebas. La migración de lectura es barata y deja un vocabulario único. |
| **Guardar colores hexadecimales libres por capa** | Rompe el contraste AA garantizado, impide resolver el tema y obliga a validar el color en cada render. Los roles cerrados mantienen la identidad visual y la accesibilidad. |
| **Escribir una migración SQL `0011` que reescriba los documentos** | La tabla no cambia y reescribir JSON de usuario en una migración añade riesgo y una copia previa innecesaria. La migración de lectura en el dominio es reversible y no toca la base hasta que el usuario guarda. |
| **Persistir la visibilidad solo en la sesión, como #153** | El usuario espera que ocultar una capa sobreviva a la recarga; el editor ya guarda el documento y negarlo obligaría a explicar una excepción. Pasa a ser una operación con historial. |

## Consecuencias

### Positivas

- El editor puede bloquear capas y darles apariencia propia sin un segundo
  documento ni claves huérfanas.
- Duplicar, transferir y remapear conservan bloqueo y estilo porque viajan en la
  misma capa.
- Los mapas v1 siguen abriéndose: la migración es de lectura y no requiere copia
  de base ni `user_version` nuevo.
- El vocabulario `region`/`path`/`point` coincide con la geometría y simplifica
  las herramientas y la importación.
- Los colores siguen siendo roles del tema; cambiar de tema no reescribe nada.

### Negativas y riesgos

- Un build anterior a #154 no puede mostrar un mapa guardado en v2; los datos
  quedan intactos, pero el mapa no se ve hasta volver a una versión compatible.
- El documento crece por capa (seis campos nuevos) y el límite de 8 MiB se
  consume antes en mapas con muchas capas; el límite se mantiene y se valida.
- La lectura v1→v2 añade una rama de validación que hay que probar con datos
  reales de #153, transferencia y duplicado.
- El estilo por capa multiplica las combinaciones visuales; la UI limita los
  valores a roles y rangos cerrados para no romper el contraste.
- La visibilidad persistida cambia el comportamiento de #153: ocultar una capa
  ya no es un gesto efímero y el manual debe explicarlo.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios de layout: el editor de #154 usa el mismo lienzo y panel; el estilo por capa se edita en el panel de propiedades a 240/280/320 px. |
| Temas (Claro/Oscuro) | Los roles se resuelven con `--entity-*`; el estilo guardado no fija colores y cambiar de tema no recrea el mapa ni reescribe el documento. |
| Accesibilidad | Los controles de estilo usan etiquetas, valores textuales y `aria-valuetext`; el bloqueo se comunica con texto y no solo con un candado. |
| Seguridad y privacidad | Sin cambios de IPC ni de red: el documento sigue validándose con Zod y no admite HTML ni referencias remotas. |
| Datos y preservación | Sin migración SQL; `0010_maps` intacta. La lectura v1→v2 no reescribe hasta guardar. Copias, papelera y transferencia conservan el documento tal cual. |
| Coste | 0 €/mes: no se añaden dependencias ni servicios. |

## Riesgos y mitigación

| Riesgo | Límite o coste | Mitigación | Seguimiento |
|---|---|---|---|
| Un build anterior abre un documento v2 | El mapa no se muestra, pero no se borra ni se convierte. | Aviso de documento no válido; el manual y el formato portable declaran la incompatibilidad hacia delante. No se ofrece vista de consulta. | #154 |
| Pérdida de estilo al duplicar o transferir | Sin coste; el estilo viaja en la capa. | `remapMapDocument` conserva `style` y `locked`; pruebas de duplicado y round-trip v3. | #154 |
| Crecimiento del documento por capa | Límite duro de 8 MiB y 64 capas. | Validación al guardar e importar; error tipado sin escritura parcial. | #154 |
| Migración de lectura incompleta | Solo afecta a mapas v1 de #153. | Pruebas con documentos v1 reales y con `place`; rechazo explícito de v3+. | #154 |
| Contraste con estilos por capa | Los roles cerrados mantienen las parejas AA. | Sin hex libres; el SVG y el lienzo comparten la misma resolución de estilo. | #154/#155 |

## Plan de revisión

- **Al cerrar #154** se comprueba que el documento v2, el estilo v2 y la
  migración de lectura cubren guardar, recargar, duplicar, transferir e
  importar; si el editor necesita otro campo de capa, se valora un v3 con una
  migración de lectura nueva y un ADR.
- **La consulta de un documento v3+ queda fuera de #154.** Si se quiere abrir un
  mapa guardado con una versión posterior sin actualizar la aplicación, se abre
  una issue propia; el estado actual es `invalid` y no se toca el dato.
- **Al abrir #155** se revisa si etiquetas, fondo raster o la exportación a
  extensión completa necesitan más campos en la capa; no se edita v2 en
  silencio.
- **Un cambio incompatible del documento o del estilo exige un ADR nuevo.** Este
  ADR no se edita para cambiar la decisión; se supersede.
- La decisión se reabre si la migración de lectura rompe mapas de #153 o si un
  build anterior deja de poder leer la base sin un aviso claro.

## Referencias

- Issue: [#154](https://github.com/gonzalitojh/world-craft/issues/154) (`M2-02b`).
- [`docs/adr/0034-editor-mapas-m2-02.md`](0034-editor-mapas-m2-02.md), D-058:
  alcance por fases y documento v1 que este ADR evoluciona sin superseder.
- [`docs/adr/0033-spike-mapas-m2-01.md`](0033-spike-mapas-m2-01.md), D-057:
  límites del motor y de la exportación.
- [`docs/adr/0008-maplibre-terra-draw-react-flow-elk.md`](0008-maplibre-terra-draw-react-flow-elk.md),
  D-028: elección de MapLibre y Terra Draw.
- [`docs/base-de-datos/esquema.md`](../base-de-datos/esquema.md), §4.8: tabla
  `maps` que no cambia.
- [`docs/base-de-datos/migraciones.md`](../base-de-datos/migraciones.md):
  `0010_maps` intacta y ausencia de migración SQL para v2.
- [`docs/persistencia.md`](../persistencia.md), §3.5: documento, estilo y
  lectura v1→v2.
- [`docs/formato-de-exportacion.md`](../formato-de-exportacion.md), §4.5 y
  §4.6: mapas v2 en el ZIP y exportación de un mapa suelto.
- [`docs/diseno/mapas-issue-154.md`](../diseno/mapas-issue-154.md): contrato
  UI/UX del editor.
- [`docs/registro-decisiones.md`](../registro-decisiones.md), D-059.

## Nota de verificación (2026-11-29)

La fase B (#154) está implementada y verificada: **QA: PASS** en la tercera
pasada y **seguridad: PASS con 0 HIGH** en el re-chequeo. El MEDIUM de lectura
acotada de importación y los dos LOW (cabecera PNG y nombre importado) están
corregidos. Solo queda la **publicación local**. Los residuales LOW aceptados y
la evidencia están en [`docs/calidad/plan-de-pruebas.md`](../calidad/plan-de-pruebas.md)
y [`docs/diseno/mapas-issue-154.md`](../diseno/mapas-issue-154.md).

## Nota de seguimiento (2026-11-30)

Esta nota **no cambia** la decisión de este ADR; registra la evolución posterior:

- #155 **evoluciona** el documento `world-craft-map` y el estilo
  `world-craft-map-style` a **v3**, con etiqueta opcional por feature y fondo
  raster local en el estilo. Se mantiene la migración **solo de lectura**
  (v1/v2→v3), la escritura exclusiva de v3, la ausencia de migración SQL y
  `0010_maps` intacta. El detalle, las alternativas descartadas y los riesgos
  están en el [ADR 0036](0036-documento-estilo-mapa-v3-etiquetas-raster.md),
  D-060, que evoluciona este ADR sin supersederlo.
- La transferencia v3 seguirá leyendo paquetes v1/v2 y escribirá v3, y la
  validación de escritura pasará a `parse*` donde hoy se usa el esquema v2.
- **#155 está implementada y verificada** (2026-11-30): el ADR 0036 conserva la
  decisión y añade una nota de verificación con la migración, los canales, la
  exportación y la medición de 2.000; QA y seguridad dieron PASS.
