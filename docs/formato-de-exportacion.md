# Formato de exportación de un mundo

> **Estado:** implementado en #78 (M1-07) para el formato
> `world-craft-world` **versión 1**; en #79 (M1-08) para la biblioteca
> `world-craft-library` **versión 1**; en #114 para el formato de mundo
> **versión 2**, que mantiene la lectura de paquetes v1; actualizado en #116
> con `schemaVersion` 10 y la exclusión de las filas en cuarentena; y en #153
> con el formato de mundo **versión 3** (`maps`, miniaturas `kind: 'map'` y
> `counts.maps`) y `schemaVersion` 11, con lectura de v1, v2 y v3 (hoy también
> v4); en #154 con
> el **documento y estilo de mapa v2** (lectura de v1) y la **exportación de un
> mapa suelto** a GeoJSON, SVG y PNG; y en #155 con el **documento y estilo de
> mapa v3** (etiquetas y fondo raster, lectura de v1/v2) y la exportación
> cartográfica; en #185 (rebanada 2C-a de #171) con el **paquete de mundo v4
> condicional**: `formatVersion` 3 o 4 según haya mapas v4, documentos v3/v4 en
> `world.json`; y en #187 (rebanada 2C-b de #171) con la **importación de
> paquetes v1–v4**, que conserva los mapas v4; desde 172B (#191) se abren en el
> editor raster, que ajusta capas y escala, mide y guarda con autoguardado. La
> exportación y la importación de mundos usan el mismo contrato; el detalle de
> las decisiones está en el [ADR 0029](adr/0029-world-export-import.md) (D-052),
> el [ADR 0030](adr/0030-settings-data-and-full-deletion.md) (D-053), el
> [ADR 0031](adr/0031-descripcion-enriquecida-del-mundo-y-formato-v2.md) (D-054),
> el [ADR 0032](adr/0032-assets-world-fk-quarantine.md) (D-056), el
> [ADR 0034](adr/0034-editor-mapas-m2-02.md) (D-058), el
> [ADR 0035](adr/0035-documento-estilo-mapa-v2.md) (D-059), el
> [ADR 0036](adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md) (D-060), el
> [ADR 0039](adr/0039-documento-mapa-v4.md) (D-063), el
> [ADR 0040](adr/0040-persistencia-documento-mapa-v4.md) (D-064), el
> [ADR 0041](adr/0041-exportacion-paquete-mundo-v4.md) (D-065) y el
> [ADR 0042](adr/0042-importacion-paquete-mundo-v4.md) (D-066) del
> [registro](registro-decisiones.md).
> **Ámbito:** estructura del ZIP de mundo y de la biblioteca total, campos de
> `manifest.json`, `world.json` y `settings.json`, checksums, compatibilidad,
> exclusiones y política de importación.

## 1. Qué es

Un archivo de mundo es un **ZIP abierto y legible** que contiene un mundo
completo: su descripción, fichas, tipos personalizados, etiquetas, relaciones,
versiones de la descripción, imágenes y mapas con sus miniaturas y fondos
raster. Se puede inspeccionar con cualquier
herramienta de ZIP y con un editor de texto; no hace falta World Craft para leer
los JSON.

La exportación incluye **siempre los assets**. La importación **siempre crea un
mundo nuevo** y nunca modifica los mundos existentes.

Además del archivo de un mundo, Ajustes → Datos ofrece **Exportar todos los
datos**, que genera una **biblioteca** `world-craft-library` v1: un ZIP con un
paquete de mundo por cada mundo vivo, un `settings.json` y una copia completa de
SQLite. Se documenta en la sección 11 de este archivo.

## 2. Estructura del ZIP

El ZIP contiene exactamente estas entradas, sin directorios, sin miniaturas
derivadas de imágenes y sin archivos desconocidos:

```text
manifest.json
world.json
assets/<uuidv7>.webp
assets/<uuidv7>.webp
...
```

| Entrada | Obligatoria | Contenido |
|---|---|---|
| `manifest.json` | Sí, exactamente una | Identidad del formato, versión, mundo de origen, recuentos, avisos y lista de archivos con tamaño y SHA-256. |
| `world.json` | Sí, exactamente una | Mundo, tipos, etiquetas, assets, fichas con versiones, relaciones y mapas. |
| `assets/<uuidv7>.webp` | Una por asset referenciado | Imagen canónica en WebP. El nombre es el UUIDv7 del asset y la extensión es siempre `.webp`. |

### 2.1 Política de nombres

La importación aplica una lista blanca cerrada. Se rechaza el ZIP completo
(`TRANSFER_ENTRY_REJECTED`) si una entrada:

- tiene una ruta distinta de `manifest.json`, `world.json` o
  `assets/<uuidv7>.webp`;
- contiene `\`, `:`, NUL, una letra de unidad, una ruta absoluta, un segmento
  `.` o `..`, un nombre reservado de Windows (`CON`, `NUL`, `COM1`…) o termina
  en `/`;
- usa mayúsculas (`Assets/…` no es válido);
- es un directorio, un enlace simbólico, una entrada cifrada o una compresión
  no admitida;
- repite otra ruta sin distinguir mayúsculas;
- supera los **140 caracteres** de ruta.

El lector exige exactamente un manifiesto y un `world.json`, y como máximo
8.000 assets. El manifiesto no se incluye a sí mismo en `files`.

## 3. `manifest.json`

Es la única fuente de verdad sobre los archivos del paquete. El esquema Zod es
**estricto**: un campo desconocido, un checksum mal formado, una ruta fuera de
la política o un recuento incoherente invalidan el paquete entero.

### 3.1 Campos

| Campo | Tipo | Regla |
|---|---|---|
| `format` | string | Literal `world-craft-world`. |
| `formatVersion` | number | `1`, `2`, `3` o `4`. La escritura usa **3** si todos los mapas son v3 y **4** si al menos uno lleva documento v4. El lector acepta `1` (descripción del mundo en texto plano), `2` (ProseMirror sin mapas), `3` y `4`; `5` o superior se rechaza con `TRANSFER_FORMAT_UNSUPPORTED`. |
| `schemaVersion` | number | `PRAGMA user_version` de la base de origen (hoy **11**); entero ≥ 1. Si supera el `user_version` instalado, la importación lo rechaza con `TRANSFER_FORMAT_UNSUPPORTED` antes de leer `world.json` o extraer assets. |
| `appVersion` | string | Versión de World Craft que exportó, de 1 a 40 caracteres. |
| `exportedAt` | string | Fecha ISO 8601 en UTC, de 20 a 40 caracteres y parseable. |
| `assetsIncluded` | boolean | Siempre `true`. |
| `world.sourceId` | UUIDv7 | ID del mundo en la instalación de origen. Es informativo: la importación genera uno nuevo. |
| `world.name` | string | Nombre del mundo, 1–120 caracteres; debe coincidir con `world.json`. |
| `world.slug` | string | Slug del mundo, 1–80 caracteres; debe coincidir con `world.json`. |
| `counts` | objeto | `entities`, `entityTypes`, `relationTypes`, `tags`, `relations`, `versions`, `assets` y `maps` (desde v3), enteros ≥ 0. Deben coincidir con `world.json`. |
| `files` | array | Uno o más archivos; no incluye el propio manifiesto. |
| `warnings` | array | Avisos agregados del saneado; sin códigos repetidos. Puede estar vacío. |

### 3.2 `files`

Cada elemento tiene **exactamente** tres campos:

| Campo | Tipo | Regla |
|---|---|---|
| `path` | string | `world.json` o `assets/<uuidv7>.webp`; 1–140 caracteres. |
| `size` | number | Bytes descomprimidos, entero ≥ 0. |
| `sha256` | string | 64 caracteres hexadecimales en minúsculas. |

El conjunto real de entradas del ZIP debe coincidir **exactamente** con
`files`: ni archivos de más ni de menos, y con el mismo tamaño declarado. Cada
asset de `world.json` debe tener su archivo en `files`.

Los metadatos de imagen (`assetId`, `kind`, `mime`, `width`, `height`, `alt` y
`createdAt`) **no se duplican en `files`**: viven en el bloque `assets` de
`world.json`, y el manifiesto solo lleva la ruta, el tamaño y el hash de cada
archivo. Los recuentos están en `manifest.counts`, no dentro del bloque `world`.

### 3.3 `warnings`

Cada aviso tiene `code` y `count` (entero ≥ 1). Los códigos son una lista
cerrada:

| Código | Significado |
|---|---|
| `broken-entity-link` | Enlace interno a una ficha que no existe en el paquete. |
| `broken-reference-attribute` | Campo de referencia a una ficha ausente. |
| `broken-gallery-asset` | Imagen de galería que no está en el paquete. |
| `missing-entity-image` | Imagen principal ausente. |
| `missing-world-cover` | Portada del mundo ausente. |
| `missing-map-thumbnail` | Miniatura de un mapa ausente o no disponible; el mapa se importa sin ella. |
| `missing-entity-type` | Ficha cuyo tipo personalizado no está en el paquete. |
| `missing-relation-type` | Relación con un tipo que no está en el paquete. |
| `missing-tag` | Etiqueta de una ficha que no está en el paquete. |
| `broken-relation-endpoint` | Relación con un extremo ausente. |
| `duplicate-relation` | Relación repetida o autorreferencia. |
| `unknown-version-origin` | Origen de versión desconocido, normalizado a `auto`. |
| `invalid-attribute` | Valor de campo que no encaja en la plantilla. |
| `invalid-version` | Versión con una descripción ilegible. |

Los avisos nunca incluyen rutas, IDs, nombres ni contenido.

### 3.4 Ejemplo ficticio

Ejemplo abreviado y válido de forma. Los checksums son de relleno; un archivo
real debe contener el SHA-256 verdadero de sus bytes descomprimidos.

```json
{
  "format": "world-craft-world",
  "formatVersion": 3,
  "schemaVersion": 11,
  "appVersion": "0.1.0",
  "exportedAt": "2026-11-25T10:00:00.000Z",
  "assetsIncluded": true,
  "world": {
    "sourceId": "0193b4c2-7d1e-7a2b-8c3d-4e5f60718293",
    "name": "Crónica de las Mareas",
    "slug": "cronica-de-las-mareas"
  },
  "counts": {
    "entities": 2,
    "entityTypes": 1,
    "relationTypes": 1,
    "tags": 1,
    "relations": 1,
    "versions": 1,
    "assets": 1,
    "maps": 0
  },
  "files": [
    {
      "path": "world.json",
      "size": 2500,
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    },
    {
      "path": "assets/0193b4c2-7d20-7e4f-a5b6-1728394a5b6c.webp",
      "size": 1024,
      "sha256": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"
    }
  ],
  "warnings": []
}
```

Un mundo con al menos un mapa v4 usa el mismo manifiesto con
`formatVersion: 4`; no cambia ningún otro campo. En ese caso `world.json` se
escribe compacto (sección 4.5).

## 4. `world.json`

Contiene únicamente contenido vivo e implementado. El esquema es estricto y
rechaza campos desconocidos. Los recuentos del manifiesto deben coincidir con
este archivo y el nombre y el slug del mundo deben ser los mismos.

### 4.1 Bloques

| Bloque | Contenido |
|---|---|
| `format` / `formatVersion` | Literal `world-craft-world`; la escritura usa `3` si todos los mapas son v3 y `4` si alguno lleva documento v4. El lector acepta `1`, `2`, `3` y `4`. |
| `world` | `name`, `slug`, `summary`, `description`, `genres` (máx. 8), `language` (`es`, `en` o `it`), `createdAt`, `updatedAt`. **No** incluye estado de archivo. En v2, `description` es un documento de ProseMirror o `null`; en v1 era texto plano. |
| `entityTypes` | `{ "version": 1, "types": [...] }` con los tipos **personalizados** (`entity-types.v1`). Los 18 del sistema son implícitos. |
| `relationTypes` | `{ "version": 1, "types": [...] }` con los tipos de relación **personalizados** (`relation-types.v1`). Los 18 del sistema son implícitos. |
| `tags` | Etiquetas del mundo: `name`, `color`, `createdAt`. |
| `assets` | Metadatos de los assets referenciados: `id`, `kind` (`image` o `map` desde v3), `alt` (hasta 500 caracteres o `null`), `width` y `height` (enteros ≥ 1 o `null`) y `createdAt`. El archivo está en `assets/<id>.webp`. |
| `maps` | Mapas vivos: `id`, `name`, `description`, `document` (`world-craft-map` v3 o, en un paquete v4, también v4), `style` (`world-craft-map-style` v3; se aceptan v1 y v2 y se normalizan), `bounds`, `revision`, `featureCount`, `thumbnailAssetId`, `createdAt` y `updatedAt`. En v1/v2 se normaliza a `[]`. Un paquete v3 solo admite documentos v3; uno v4 admite v3 y v4. |
| `entities` | Fichas vivas con `id`, `typeKey`, `name`, `slug`, `aliases`, `summary`, `description`, `attributes`, `status`, `isFavorite`, `imageAssetId`, `gallery`, `tagNames`, `createdAt`, `updatedAt` y `versions`. |
| `relations` | Relaciones entre fichas vivas: `sourceId`, `targetId`, `typeKey`, `label`, `inverseLabel`, `notes`, `strength` (1–5), `metadata`, `createdAt`, `updatedAt`. |
| `coverAssetId` | Asset de portada o `null`. |

### 4.2 Tipos personalizados

Un tipo de entidad personalizado tiene `key`, `name`, `icon`, `color` y
`fields`. `color` es uno de `moss`, `ochre`, `danger` o `prussian`; `icon` es
una de las claves del catálogo (`compass`, `crown`, `sparkles`…). Una plantilla
de campos vacía es válida.

Cada campo tiene `key`, `label`, `type` y `required`; según el tipo añade:

| `type` | Campos adicionales |
|---|---|
| `text` | `maxLength` opcional. |
| `number` | `min` y `max` opcionales. |
| `date` | — |
| `select` | `options` con `value` y `label`; al menos una. |
| `reference` | `targetTypeKey` opcional. |

Un tipo personalizado no puede usar una clave del sistema. Una relación
personalizada tiene `key`, `name`, `inverseName` y `color`, y tampoco puede usar
una clave del sistema.

### 4.3 Fichas, versiones y galería

- `status` es `active`, `draft` o `archived`.
- `attributes` es un objeto de valores de texto o número, validado contra la
  plantilla del tipo.
- `description` es un documento de ProseMirror o `null`. La lista de nodos y
  marcas es cerrada: párrafos, títulos 1–3, listas, cita, texto, salto y enlaces
  internos `wc-entity://<uuidv7>`. No hay HTML.
- `gallery` es una lista ordenada de `{ "assetId": "<uuidv7>" }`, sin repetir y
  con un máximo de 20.
- `tagNames` contiene nombres de etiqueta del mundo, sin repetir y con un máximo
  de 12.
- `versions` contiene el historial de la descripción: `description`, `label`
  (1–120 o `null`), `origin` (`auto`, `manual` o `restore`) y `createdAt`.
- `aliases` admite hasta 10 valores.

### 4.3.1 Descripción del mundo

Desde `formatVersion 2`, `world.description` es un documento de ProseMirror o
`null`, con la misma lista cerrada de nodos y marcas que la descripción de una
ficha. Los enlaces internos son `wc-entity://<uuidv7>` y solo apuntan a fichas
del propio paquete; al exportar e importar se remapean con el resto de IDs. Un
enlace que no se puede resolver se quita conservando el texto y se cuenta como
`broken-entity-link`.

- Límite de texto plano: **4.000 caracteres**; límite del JSON: **200.000
  caracteres**. El segundo se valida al parsear; el primero, al convertir el
  documento en texto plano.
- `description_text` **no viaja** en el paquete: se recalcula al importar a
  partir del documento, igual que en las fichas.
- Un paquete `formatVersion: 1` guarda `world.description` como texto plano de
  hasta 4.000 caracteres. Al leerlo se convierte a documento párrafo a párrafo,
  normalizando `CRLF`/`CR`, tabuladores y espacios, y se valida con el esquema
  del mundo antes de continuar. Un paquete v1 y otro v2 del mismo mundo producen
  la misma descripción visible.

### 4.4 Ejemplo ficticio

El ejemplo es un mundo pequeño completo: dos fichas, un tipo personalizado, un
tipo de relación, una etiqueta, un asset, una versión y una relación.

```json
{
  "format": "world-craft-world",
  "formatVersion": 2,
  "world": {
    "name": "Crónica de las Mareas",
    "slug": "cronica-de-las-mareas",
    "summary": "Un archipiélago de mareas grises.",
    "description": {
      "type": "doc",
      "content": [
        {
          "type": "paragraph",
          "content": [
            { "type": "text", "text": "Un mundo de mareas y faros." }
          ]
        }
      ]
    },
    "genres": ["Fantasía", "Aventura"],
    "language": "es",
    "createdAt": 1760000000000,
    "updatedAt": 1760100000000
  },
  "entityTypes": {
    "version": 1,
    "types": [
      {
        "key": "navegante",
        "name": "Navegante",
        "icon": "compass",
        "color": "prussian",
        "fields": [
          {
            "key": "rango",
            "label": "Rango",
            "type": "text",
            "required": false,
            "maxLength": 80
          }
        ]
      }
    ]
  },
  "relationTypes": {
    "version": 1,
    "types": [
      {
        "key": "mentor-of",
        "name": "Mentor de",
        "inverseName": "Aprendiz de",
        "color": "moss"
      }
    ]
  },
  "tags": [
    {
      "name": "Navegante",
      "color": "moss",
      "createdAt": 1760000000000
    }
  ],
  "assets": [
    {
      "id": "0193b4c2-7d20-7e4f-a5b6-1728394a5b6c",
      "kind": "image",
      "alt": "Retrato de Aria",
      "width": 800,
      "height": 1000,
      "createdAt": 1760000000000
    }
  ],
  "entities": [
    {
      "id": "0193b4c2-7d21-7b3c-8d4e-5f60718293a4",
      "typeKey": "navegante",
      "name": "Aria",
      "slug": "aria",
      "aliases": [],
      "summary": "Capitana del faro.",
      "description": {
        "type": "doc",
        "content": [
          {
            "type": "paragraph",
            "content": [
              { "type": "text", "text": "Capitana del faro de las mareas." }
            ]
          }
        ]
      },
      "attributes": { "rango": "Capitana" },
      "status": "active",
      "isFavorite": true,
      "imageAssetId": "0193b4c2-7d20-7e4f-a5b6-1728394a5b6c",
      "gallery": [
        { "assetId": "0193b4c2-7d20-7e4f-a5b6-1728394a5b6c" }
      ],
      "tagNames": ["Navegante"],
      "createdAt": 1760000000000,
      "updatedAt": 1760100000000,
      "versions": [
        {
          "description": null,
          "label": "Retrato inicial",
          "origin": "manual",
          "createdAt": 1760050000000
        }
      ]
    },
    {
      "id": "0193b4c2-7d22-7c4d-9e5f-60718293a4b5",
      "typeKey": "navegante",
      "name": "Bren",
      "slug": "bren",
      "aliases": [],
      "summary": null,
      "description": null,
      "attributes": { "rango": "Grumete" },
      "status": "draft",
      "isFavorite": false,
      "imageAssetId": null,
      "gallery": [],
      "tagNames": [],
      "createdAt": 1760010000000,
      "updatedAt": 1760010000000,
      "versions": []
    }
  ],
  "relations": [
    {
      "sourceId": "0193b4c2-7d21-7b3c-8d4e-5f60718293a4",
      "targetId": "0193b4c2-7d22-7c4d-9e5f-60718293a4b5",
      "typeKey": "mentor-of",
      "label": null,
      "inverseLabel": null,
      "notes": "Formada en el faro.",
      "strength": 4,
      "metadata": {},
      "createdAt": 1760060000000,
      "updatedAt": 1760060000000
    }
  ],
  "maps": [],
  "coverAssetId": "0193b4c2-7d20-7e4f-a5b6-1728394a5b6c"
}
```

### 4.5 Mapas, documentos y miniaturas (v3 y v4)

Un mapa del paquete conserva el documento y el estilo con la misma forma que la
base; al importar se remapean los IDs de sus capas y elementos (v3) o de sus
operaciones (v4). El
paquete es **v3** si todos los mapas llevan documento v3 y **v4** si al menos
uno lleva documento v4; un paquete v4 puede mezclar documentos v3 y v4.

- `document` v3: `format: "world-craft-map"`, `version: 3`, capas ordenadas con
  `visible`, `locked` y `style`, y features planas con `layerId`. Los tipos son
  `region`, `path` y `point`. Cada feature puede llevar una **`label` opcional**
  `{ text 1..200, size 8..48, color rol cerrado o null, halo }`; el documento
  admite **500 etiquetas**. Solo `Point`, `LineString` y `Polygon`; los
  `Multi*` se **aplanan** al importar (con aviso), los **agujeros** se conservan
  y `GeometryCollection` se rechaza con un código propio. El lector acepta
  `version: 1` y `version: 2` y los normaliza a v3 (`place`→`point`,
  `locked: false`, estilo de capa `null`, `label` ausente y `background: null`).
- `document` v4: `format: "world-craft-map"`, `version: 4`, un canvas único
  **2048×1152**, las **seis capas canónicas** (`terrain`, `water`, `relief`,
  `vegetation`, `routes`, `annotations`; cada una exactamente una vez, en
  cualquier permutación) y operaciones `brush`, `stamp`, `path`
  y `label` con `id`, `layerId` y `seed`. Se conservan canvas, capas, **orden Z
  tal cual**, escala, operaciones, semillas y anotaciones; el documento viaja
  **compacto** y no
  puede superar **8 MiB** en esa forma. Un documento v4 **no admite `bounds`**:
  debe ser `null`. No se normaliza a v3 ni se convierte.
- `style`: `format: "world-craft-map-style"`, `version: 3`, con `fill`, `stroke`,
  `width` y `opacity` por familia, roles de color cerrados o `null`, y un
  **`background`** `null` o `{ assetId, bounds { west, south, east, north },
  opacity 0..1 }` que referencia un asset local del mismo mundo con
  `kind: "map"`. No hay hex libres. El lector acepta v1 (`color`→`fill`/`stroke`,
  `strokeWidth`→`width`, `place`→`point`) y v2, y los normaliza a v3.
- `bounds`: objeto con el encuadre o `null`. En un documento v4 debe ser
  `null`; en un documento v3 dentro de un paquete v4 se conserva como hasta
  ahora.
- `revision` y `featureCount`: se conservan y se validan. En v4 el recuento
  cuenta **operaciones** y el documento se limita a **8 MiB compactos**,
  **20.000 operaciones**, **5.000 trazos**, **10.000 sellos** y **4.096 puntos
  por operación**. Un documento v3 no puede superar **8 MiB** ni **64 capas**,
  **2.000 elementos**, **500 etiquetas** o **10.000 vértices por elemento**.
- `thumbnailAssetId`: apunta a un asset del bloque `assets` con
  `kind: "map"`. Si falta o no es válido, el mapa se importa **sin miniatura** y
  se cuenta `missing-map-thumbnail`; no se rechaza el mundo entero.

El asset de la miniatura y el del **fondo raster** se remapean como cualquier
otro asset y sus archivos viajan en `assets/<uuidv7>.webp`. Si el fondo
referenciado falta o su asset no es `kind: "map"`, el paquete se rechaza con un
código propio en lugar de importar un mapa roto. Los nombres de los mapas
importados son únicos dentro del mundo; la validación v3 rechaza duplicados. Los
mapas v3 de un paquete **no se pueden importar en builds anteriores a #155**;
los paquetes v1/v2/v3 siguen leyéndose. Un paquete **v4** se lee e **importa**
desde 2C-b (#187): se crea un mundo nuevo y se conservan documento, canvas,
capas, operaciones, semillas, anotaciones, estilo, `bounds: null`, miniatura y
assets. Los mapas v4 aparecen en la lista y se abren en el editor raster desde
172B (#191), que ajusta capas y escala, mide y guarda con autoguardado; no hay
pérdida de datos y un
mapa v3 del mismo paquete se abre y se edita como siempre. Un build anterior a
2C-a no lee un paquete v4 y uno anterior a 2C-b no lo importa: debe actualizarse.

### 4.6 Exportación de un mapa suelto (#154 y #155)

Además del ZIP de mundo, el editor exporta **un mapa** a un archivo local. No es
un formato de paquete ni sustituye a la exportación del mundo: el diálogo nativo
vive en el proceso principal y solo se exportan las **capas visibles** (también
en la extensión completa, D-155-11). Puedes elegir el **encuadre actual** o la
**extensión completa** del contenido visible y decidir si el SVG/PNG incluyen
**etiquetas**, **escala** y **leyenda**. El renderer envía el formato, un nombre
sugerido sin extensión ni rutas y los bytes; el proceso principal valida, escribe
con temporal + renombrado atómico y devuelve únicamente
`{ status, fileName }` o `{ status: 'cancelled' }`.

| Formato | Contenido | Límite |
|---|---|---:|
| GeoJSON | `FeatureCollection` con las features de las capas visibles, sus geometrías y propiedades. Añade `worldCraftLayerId` para conservar la capa al reimportar; no guarda colores, grosores **ni etiquetas**. | **8 MiB** |
| SVG | Dibujo vectorial del encuadre actual o de la extensión completa, determinista, con el fondo del tema y las capas visibles en orden. Incluye las **etiquetas escapadas**, la **escala** y la **leyenda** si se marcan, y el **fondo raster** como `<image href="data:image/webp;base64,…">` si no supera **1,5 MiB**; si lo supera, se omite con el aviso `backgroundOmitted`. No incluye propiedades del usuario, selección ni handles. | **16 MiB** |
| PNG | Imagen del encuadre actual o de la extensión completa de al menos **1.920 px** de ancho: `clamp(1920, 2 × ancho CSS, 4096)` con alto proporcional y tope **2.304 px**. Compone el fondo raster y los mismos rótulos opcionales. | **32 MiB** |

Reglas:

- El contenido se valida antes de abrir el diálogo: GeoJSON debe ser una
  `FeatureCollection` válida, el SVG debe tener raíz `<svg` y no puede llevar
  `DOCTYPE` ni `ENTITY`, y el PNG debe empezar por su firma binaria.
- Cancelar el diálogo nativo no es un error y no escribe nada. El nombre se
  sanea para Windows (NFC, caracteres prohibidos, nombres reservados y 80
  caracteres) y la extensión se añade o corrige según el formato.
- El renderer nunca recibe rutas absolutas y las exportaciones **no se acumulan
  en `userData`**: se escriben solo en el destino elegido y los mapas temporales
  del PNG se destruyen.
- La **importación** de GeoJSON es la operación inversa: máximo **5 MiB** y
  **2.000 elementos** por archivo, **directa a la capa activa** (visible y
  desbloqueada, sin diálogo ni vista previa), validación atómica (si una feature
  falla no se aplica ninguna), IDs nuevos y rechazo de `GeometryCollection` y
  geometrías no admitidas. Los `Multi*` se **aplanan** con aviso y los polígonos
  con **agujeros** se importan como **solo lectura**. El lote se aplica como un
  único paso de historial.

## 5. Checksums

- Cada `sha256` del manifiesto es el SHA-256 de los **bytes descomprimidos** de
  la entrada, no del archivo comprimido.
- La importación comprueba tamaño y SHA-256 de `world.json` antes de parsearlo y
  de cada asset antes de procesarlo. Si no coinciden, falla con
  `TRANSFER_CHECKSUM_MISMATCH` y no toca los datos existentes. El CRC del
  contenedor ZIP no se usa como garantía: la comprobación fuerte es el SHA-256.
  Un archivo truncado o ilegible se rechaza antes de extraer.
- La exportación verifica el ZIP recién escrito: vuelve a leer el manifiesto,
  `world.json` y cada asset, y compara tamaño y SHA-256 antes de publicar el
  archivo con `rename`.

## 6. Inspección sin World Craft

Un ZIP de mundo se puede abrir con el Explorador de Windows o con PowerShell.
Los ejemplos usan rutas ficticias.

```powershell
# 1. Extraer el ZIP en una carpeta de trabajo.
Expand-Archive -LiteralPath 'C:\datos\cronica-de-las-mareas.zip' `
  -DestinationPath 'C:\datos\cronica-inspeccion'

# 2. Leer el manifiesto como objeto.
Get-Content -LiteralPath 'C:\datos\cronica-inspeccion\manifest.json' -Raw |
  ConvertFrom-Json

# 3. Leer el contenido del mundo como objeto.
Get-Content -LiteralPath 'C:\datos\cronica-inspeccion\world.json' -Raw |
  ConvertFrom-Json

# 4. Calcular el SHA-256 de un archivo descomprimido.
Get-FileHash -Algorithm SHA256 `
  -LiteralPath 'C:\datos\cronica-inspeccion\world.json'
```

Compara el valor de `Get-FileHash` con el `sha256` de `files` para
`world.json`. Repite el cálculo con cada archivo de `assets/`. `Expand-Archive`
no valida checksums: solo sirve para inspeccionar. No ejecutes la aplicación
sobre una carpeta extraída ni muevas archivos a `assets/worlds` a mano.

## 7. Compatibilidad y evolución

- **`formatVersion` superior a 4:** se rechaza con
  `TRANSFER_FORMAT_UNSUPPORTED` antes del parse estricto, para invitar a
  actualizar World Craft.
- **`formatVersion` 4:** se acepta en el manifiesto, en `world.json` y en la
  **importación** desde 2C-b (#187); el mundo puede contener documentos v3 y v4,
  y un documento v4 exige `bounds: null`. La exportación lo usa solo si hay al
  menos un mapa v4. Un paquete v4 se importa como mundo nuevo y conserva sus
  mapas; los mapas v4 aparecen en la lista y se abren en el editor raster desde
  172A (#190). Un manifiesto 3 con mundo 4 (o al revés) se rechaza con
  `TRANSFER_MANIFEST_INVALID`.
- **`formatVersion` 1:** se acepta y se convierte. Su `world.description` de
  texto plano se transforma en documento párrafo a párrafo antes de validarse; el
  resto del paquete se lee con la misma política que v2 y los mapas quedan vacíos.
- **`formatVersion` 2:** se acepta y se normaliza a v3 con `maps: []` y assets
  sin `kind` explícito tratados como `image`.
- **`formatVersion` distinto de 1, 2, 3 o 4** (por ejemplo `0`): el Zod estricto
  lo rechaza como manifiesto o mundo inválido.
- **La escritura:** usa `3` si todos los mapas son v3 y `4` si alguno es v4; el
  manifiesto escribe la misma versión que `world.json` y la verificación exige
  coherencia (manifiesto 1/2 → mundo 3, 3↔3 y 4↔4).
- **`schemaVersion` superior al de la aplicación:** se rechaza con
  `TRANSFER_FORMAT_UNSUPPORTED` después de validar el manifiesto y antes de leer
  `world.json` o extraer assets. La versión instalada se compara con la del
  manifiesto; los valores iguales o anteriores se aceptan y su contenido se
  valida con Zod estricto. Un cambio de esquema que altere el contenido exigirá
  además un `formatVersion` nuevo. **`schemaVersion` 11** corresponde a `maps` y
  a la migración `0010_maps`; los paquetes v2 con `schemaVersion` 10 se siguen
  aceptando porque no traen mapas.
- **Mapas v1, v2, v3 y v4:** el lector de v3 acepta documentos y estilos v1 y v2
  y los normaliza a v3 (etiqueta ausente y `background: null`); la escritura usa
  v3. Un paquete v3 solo admite documentos v3. Un paquete v4 admite documentos
  v3 y v4; el documento v4 no se migra, se conserva compacto y su `bounds` debe
  ser `null`. Un build anterior a #155 no puede leer mapas v3 y uno anterior a
  2C-a no puede leer un paquete v4: los datos no se convierten ni se borran, y el
  mapa no se muestra hasta volver a una versión compatible. La exportación del
  mundo sirve de salida desde una versión compatible. Un paquete v4 exportado
  **se puede importar desde 2C-b (#187)**; un build anterior a 2C-b no puede
  hacerlo y debe actualizarse.
- **Campos desconocidos:** se rechazan. No hay campos opcionales fuera de los
  documentados.
- **Bloques futuros:** manuscritos, escenas y juego no existen en v3 y no se
  aceptan aunque estén vacíos; los mapas sí forman parte del formato.
- **Un mundo archivado** puede exportarse, pero el formato no guarda su estado:
  al importarlo queda activo.

## 8. Qué se excluye

| Excluido | Motivo |
|---|---|
| Papelera y contenido purgado | Solo viaja contenido vivo de mundos vivos; lo purgado ya no existe. |
| Filas en cuarentena (`assets_quarantine` y sus referencias) | Son metadatos de assets sin mundo; ningún mundo del paquete las referencia y no se exportan. |
| `assets_quarantine_references` | Auditoría interna de la migración; no es contenido portable del mundo. |
| `activity_log` | Historial local de la instalación, no contenido del mundo. |
| Índice FTS5 y `search_documents` | Es reconstruible; los triggers lo repueblan al importar. |
| Preferencias de aplicación (`app_settings`, claves `ui.*`) | Son de la aplicación, no del mundo. |
| Miniaturas derivadas `.thumb.webp` de las imágenes | Se regeneran al importar con los límites del servicio de assets. La miniatura de un mapa **sí** viaja como asset `kind: 'map'`. |
| Assets no referenciados | Solo viajan portada, imágenes principales, galería, miniaturas de mapas y fondos raster referenciados. |
| IDs internos de los tipos del sistema | Los 18 tipos de entidad y los 18 de relación se resuelven por clave. |
| `description_text` | Se recalcula en la importación a partir de la descripción. |
| `relative_path` | La ruta canónica se reconstruye con el nuevo `worldId` y el nuevo `assetId`. |
| Fechas de borrado o archivo (`deleted_at`, `archived_at`) | El paquete solo contiene filas vivas y el mundo importado queda activo. |
| Rutas del sistema y estado de archivo | No se exponen rutas ni estados de la instalación. |
| Manuscritos, escenas y juego | No están implementados en el MVP; no se añaden bloques vacíos. |
| Preferencias de ventana, tema o idioma | Son de la aplicación y viven en `app_settings`. |

## 9. Política de importación

> **Alcance (2C-b).** Esta política se aplica a paquetes **v1, v2, v3 y v4**.
> Un paquete **v4** se importa desde #187 como mundo nuevo y conserva su
> documento; sus mapas v4 aparecen en la lista y se abren en el editor raster
> desde 172A (#190). Un paquete con manifiesto 3 y mundo 4 (o al revés) se
> rechaza como inválido. La exportación v4 ya es importable.

1. **Siempre un mundo nuevo.** No se fusiona ni se sobrescribe nada. Los IDs
   internos se regeneran: mundo, tipos personalizados, tipos de relación,
   etiquetas, assets, **mapas y los IDs de sus capas y elementos**, fichas,
   versiones, relaciones y la fila de actividad.
2. **Referencias remapeadas.** Enlaces `wc-entity://`, campos `reference`,
   galería, imagen principal, portada, miniatura de mapa y relaciones se
   reescriben con el mapa de IDs. Las etiquetas se resuelven por nombre exacto
   (las mayúsculas importan) y los tipos del sistema por clave. Un enlace del
   mundo o de una ficha que no se puede resolver se quita conservando el texto y
   se cuenta como `broken-entity-link`; una miniatura de mapa ausente deja el
   mapa sin imagen y se cuenta como `missing-map-thumbnail`.
3. **Descripción del mundo.** `world.description` se valida como documento (v2) o
   se convierte desde texto plano (v1) antes de insertarse; `description_text` se
   recalcula y no se copia del paquete. La descripción importada se indexa con el
   resto del mundo.
4. **Slug global.** El slug del mundo se conserva si está libre. Si ya existe en
   cualquier estado, se prueba `-2`, `-3`… hasta `-9999`, recortando la base si
   hace falta para no superar 80 caracteres. El resultado indica
   `slugAdjusted`.
5. **Saneo con avisos.** Una referencia rota se elimina y se cuenta. Una ficha
   sin tipo personalizado se descarta; sus relaciones también. Una relación sin
   extremo, con tipo ausente, autorreferente o duplicada se descarta. Un atributo
   inválido se quita; un campo obligatorio ausente no se inventa.
6. **Fechas y estado.** El mundo, los tipos personalizados y los tipos de
   relación usan la fecha de importación; las fichas, etiquetas, versiones,
   assets, mapas y relaciones conservan sus fechas originales. El mundo queda
   `active` y la actividad registra `world.imported` con `counts.maps`.
7. **Un mundo a la vez.** Solo hay una operación activa. La importación se
   prepara en `imports/.tmp/<operationId>` y los assets en
   `assets/.tmp/<operationId>/<worldId>`; la transacción y el renombrado ocurren
   juntos. Cancelar antes de `saving` limpia todo; durante `saving` ya no se
   puede cancelar.
8. **Sin copia previa.** La operación solo añade y es transaccional. Los mundos,
   fichas, imágenes, relaciones, copias y `schema_migrations` existentes no se
   tocan.

## 10. Límites

| Límite | Valor |
|---|---|
| ZIP comprimido | 8 GiB |
| Contenido descomprimido | 16 GiB |
| Entradas del ZIP | 10.000 |
| `world.json` | 256 MiB |
| `manifest.json` | 16 MiB |
| Fichas | 50.000 |
| Versiones | 500.000 |
| Relaciones | 300.000 |
| Etiquetas | 5.000 |
| Tipos de entidad personalizados | 1.000 |
| Tipos de relación personalizados | 1.000 |
| Assets | 8.000 |
| Mapas | 10.000 |
| Documento de un mapa | 8 MiB |
| Capas por mapa | 64 |
| Elementos por mapa | 2.000 |
| Vértices por elemento | 10.000 |
| Longitud de ruta | 140 caracteres |
| Ratio de compresión por entrada (importación) | 100:1 |
| Imagen | 25 MiB, 8192 px por lado, 24 Mpx |
| Descripción de una ficha | 200.000 caracteres de JSON / 50.000 de texto plano |
| Descripción de un mundo | 200.000 caracteres de JSON / 4.000 de texto plano |
| `alt` | 500 caracteres |
| Galería | 20 imágenes |
| Etiquetas por ficha | 12 |
| Alias | 10 |
| Géneros | 8 |

La **exportación de un mapa suelto** (§4.6) tiene sus propios límites: **8 MiB**
para GeoJSON, **16 MiB** para SVG y **32 MiB** para PNG; la importación GeoJSON
acepta **5 MiB** y **2.000 elementos** por archivo.

El ratio 100:1 solo se aplica al leer un ZIP ajeno. La verificación de una
exportación propia lo desactiva para no rechazar un mundo legítimamente muy
comprimible.

## 11. Biblioteca total (`world-craft-library` v1)

La acción **Exportar todos los datos** de Ajustes genera un ZIP abierto con todo
el contenido de la aplicación. No es una copia automática: es una biblioteca
portable, inspeccionable sin World Craft y con una copia completa y verificada de
la base de datos. La decisión está en el [ADR 0030](adr/0030-settings-data-and-full-deletion.md).

### 11.1 Estructura

```text
manifest.json
settings.json
database/world-craft.sqlite
worlds/<slug>.zip
worlds/<slug>.zip
...
```

| Entrada | Obligatoria | Contenido |
|---|---|---|
| `manifest.json` | Sí, exactamente una | Identidad de la biblioteca, versiones, fecha, metadatos de la base y de `settings.json`, lista de mundos con tamaño y SHA-256, recuentos y avisos agregados. No se lista a sí mismo. |
| `settings.json` | Sí, exactamente una | Preferencias de apariencia y vista de ficha (sección 11.3). |
| `database/world-craft.sqlite` | Sí, exactamente una | Copia completa y verificada de la base SQLite de la aplicación (sección 11.4). |
| `worlds/<slug>.zip` | Una por mundo vivo | Paquete `world-craft-world` de #78, en v3 desde #153 y en v4 desde 2C-a si el mundo tiene mapas v4, con el contenido vivo del mundo, sus imágenes y sus mapas. |

No hay entradas de directorio, archivos sueltos, miniaturas ni rutas fuera de
esas cuatro formas. La lista blanca es cerrada: se rechazan rutas absolutas, `\`,
`:`, NUL, segmentos `.` o `..`, nombres reservados de Windows, mayúsculas, barras
finales y slugs fuera del patrón canónico. El límite es de **5.000 paquetes de
mundo**, el manifiesto no puede superar **16 MiB** y `settings.json`, **64 KiB**.

### 11.2 `manifest.json`

```json
{
  "format": "world-craft-library",
  "formatVersion": 1,
  "schemaVersion": 11,
  "appVersion": "0.1.0",
  "exportedAt": "2026-11-26T10:00:00.000Z",
  "database": {
    "path": "database/world-craft.sqlite",
    "size": 4096,
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "integrity": "ok",
    "schemaVersion": 11
  },
  "settings": {
    "path": "settings.json",
    "size": 512,
    "sha256": "1111111111111111111111111111111111111111111111111111111111111111"
  },
  "worlds": [
    {
      "slug": "puerto-sal",
      "name": "Puerto Sal",
      "path": "worlds/puerto-sal.zip",
      "size": 20480,
      "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
      "counts": {
        "entities": 3,
        "entityTypes": 1,
        "relationTypes": 0,
        "tags": 2,
        "relations": 1,
        "versions": 4,
        "assets": 6,
        "maps": 0
      },
      "warnings": []
    }
  ],
  "counts": {
    "entities": 3,
    "entityTypes": 1,
    "relationTypes": 0,
    "tags": 2,
    "relations": 1,
    "versions": 4,
    "assets": 6,
    "maps": 0
  },
  "warnings": []
}
```

- **`schemaVersion`** es el `user_version` de la base en el momento de exportar.
  Debe coincidir con `database.schemaVersion`; hoy es 11.
- **La biblioteca sigue en `formatVersion: 1`.** No cambia su manifiesto, pero
  cada `worlds/<slug>.zip` se escribe con `world-craft-world` v3 si todos sus
  mapas son v3 y v4 si alguno es v4; la validación del manifiesto interno de cada
  paquete acepta v1, v2, v3 y v4.
- **`database.integrity`** es siempre `"ok"`: la copia se verificó antes de
  publicar.
- **`counts` y `warnings`** de la biblioteca son la suma y la fusión por código
  de los de cada mundo; un desajuste invalida el manifiesto.
- **`worlds[].path`** debe ser `worlds/<slug>.zip` y coincidir con el slug; no se
  admiten rutas repetidas ni slugs repetidos.
- Los avisos usan los mismos códigos que el formato de mundo y no se repiten por
  código dentro de una lista.
- **No hay campos opcionales ni bloques futuros.** Un campo desconocido se
  rechaza.

### 11.3 `settings.json`

```json
{
  "format": "world-craft-library-settings",
  "formatVersion": 1,
  "theme": "light",
  "density": "comfortable",
  "fontScale": "normal",
  "railCollapsed": false,
  "entityView": {
    "propertiesOpen": true,
    "propertiesWidth": 320,
    "sections": {
      "description": true,
      "attributes": false,
      "relations": false,
      "resources": false
    }
  }
}
```

Solo guarda **apariencia y memoria de la vista de ficha**. `lastView` y
`recentLocation` se quedan fuera a propósito porque apuntan a contenido concreto
y no forman parte de una biblioteca portable; la copia de la base sí los incluye.

### 11.4 `database/world-craft.sqlite`

Es una **copia completa** de la base, no un subconjunto de los mundos:

- Se obtiene con la API online de SQLite (`sqlite.backup`) sobre la conexión
  viva, se escribe como archivo temporal, se comprueba con `integrity_check` y
  `user_version`, y solo entonces se renombra a su nombre definitivo.
- Incluye **todo**: mundos, fichas, mapas, tipos, etiquetas, relaciones,
  versiones, papelera, actividad, índice de búsqueda, preferencias
  (`app_settings`, incluidos `lastView` y `recentLocation`) y las tablas de
  cuarentena `assets_quarantine` y `assets_quarantine_references`.
- Los paquetes `worlds/*.zip` **no** incluyen papelera, actividad ni
  preferencias; esas tres cosas solo están en esta copia.
- Se puede abrir con cualquier herramienta SQLite y verificar con el SHA-256 del
  manifiesto.

### 11.5 Verificación

Se aplican dos comprobaciones antes y una después de publicar:

1. Antes de empaquetar, cada paquete de mundo se relee, se valida su
   `manifest.json` interno y se comprueban sus recuentos, avisos y slug.
2. El manifiesto se valida con Zod estricto y se exige que el conjunto real de
   entradas —excepto el propio `manifest.json`— coincida exactamente con los
   tamaños declarados.
3. El ZIP final se relee entero: `settings.json` y la base se verifican por
   tamaño y SHA-256; la base se vuelve a comprobar con `integrity_check` sobre el
   staging; cada mundo se verifica por hash y por los recuentos y avisos de su
   manifiesto interno.

Un fallo en cualquier punto elimina el `.partial` y el staging, no publica nada y
conserva el destino anterior. Si `settings.json` o el manifiesto no son válidos,
el código es `DATA_LIBRARY_SETTINGS_INVALID` o `DATA_LIBRARY_MANIFEST_INVALID`;
una discrepancia de contenido devuelve `DATA_LIBRARY_VERIFY_FAILED`.

### 11.6 Exclusiones

| Excluido | Motivo |
|---|---|
| Copias automáticas de `backups/` | Son locales de la instalación y pueden ser grandes; la copia de la base ya representa el estado actual. |
| Imágenes huérfanas y `backups/orphans` | No están referenciadas por ninguna ficha. |
| Temporales de `imports/.tmp`, `exports/.tmp` y `assets/.tmp` | Son trabajo en curso, no contenido. |
| Registros de `logs/` | Diagnóstico de la instalación, no contenido del usuario. |
| `lastView` y `recentLocation` en `settings.json` | Apuntan a contenido concreto; la base completa sí los conserva. |
| La instalación y `.updaterId` | No son datos del usuario. |

La biblioteca **no** sustituye a una copia de seguridad: es una exportación
portable. Las copias automáticas siguen siendo la red de recuperación de la
instalación.

### 11.7 Importación

**No hay importación de la biblioteca completa.** La importación sigue siendo
**mundo a mundo** con `transfer:importWorld` (sección 9): se abre el paquete
`worlds/<slug>.zip` que se quiera y se crea un mundo nuevo, con IDs regenerados y
sin fusionar ni sobrescribir, conservando sus mapas y miniaturas. La copia
`database/world-craft.sqlite` se conserva como vía de recuperación manual, no
como una restauración automática.

## 12. Documentos relacionados

- [ADR 0029](adr/0029-world-export-import.md)
- [ADR 0030](adr/0030-settings-data-and-full-deletion.md)
- [ADR 0031](adr/0031-descripcion-enriquecida-del-mundo-y-formato-v2.md)
- [ADR 0034](adr/0034-editor-mapas-m2-02.md)
- [Persistencia](persistencia.md), secciones 5 y 8
- [Arquitectura](arquitectura.md), secciones 2.17, 2.18, 2.23 y 3.7
- [Continuidad](continuidad.md), sección 3.4
- [Esquema de base de datos](base-de-datos/esquema.md), secciones 4.8 y 4.15
- [Plan de pruebas](calidad/plan-de-pruebas.md), secciones 3.20 y 3.23
- [Manual de usuario](manual-de-usuario.md), secciones 4.6, 8.6 y 12.5
