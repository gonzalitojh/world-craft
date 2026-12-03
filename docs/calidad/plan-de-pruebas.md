# Plan de pruebas y calidad

> **Estado:** vigente desde el 18/11/2026 (pivote a escritorio).
> **Ámbito:** estrategia de pruebas, calidad, accesibilidad, rendimiento,
> preservación de datos y verificación antes de publicar.
> **Decisiones:** ADR 0010 (testing), ADR 0012 (datos), ADR 0013 (CI),
> ADR 0018 (empaquetado, actualizador y preservación), ADR 0019 (mundos),
> ADR 0020 (tipos de entidad y campos personalizados), ADR 0021 (fichas,
> galería, etiquetas y editor enriquecido), ADR 0022 (relaciones tipadas,
> etiquetas inversas y API del grafo), ADR 0023 (búsqueda global y paleta de
> comandos), ADR 0025 (dirección visual v2), ADR 0026 (editor mínimo y menciones),
> ADR 0027 (preferencias de interfaz persistentes) y ADR 0028 (papelera,
> versiones y copia previa a la purga), y ADR 0029 (exportación e importación
> de mundos), ADR 0030 (Ajustes y datos), ADR 0031 (formato v2) y ADR 0032
> (integridad de assets, cuarentena y purga), ADR 0033 (spike de mapas M2-01) y
> ADR 0034 (mapas de producto por fases y persistencia), ADR 0035, ADR 0036 y
> ADR 0037 (proceso proporcional al riesgo).

## 1. Principios

1. **Probar lo que puede romper datos.** Migraciones, backups, importación y
   borrados tienen prioridad sobre la cobertura cosmética.
2. **TDD pragmático.** Primero un test que reproduce el fallo o define el
   contrato; después la implementación. Sin sobreingeniería en CRUDs simples.
3. **Pirámide:** muchos tests unitarios, integración con SQLite real y pocos
   E2E de flujos críticos.
4. **Sin mocks de la base para el esquema.** Las migraciones y consultas se
   prueban contra SQLite temporal.
5. **La accesibilidad y los temas son parte de la definición de terminado.**
6. **La CI no sustituye la revisión local.** El usuario prueba antes de
   publicar.
7. **Coste proporcional.** Cada issue ejecuta lo que puede romper; la suite E2E
   completa se reserva al lote antes de fusionar en `dev` (ADR 0037).

## 2. Niveles

| Nivel | Herramienta | Qué cubre | Dónde |
|---|---|---|---|
| Unitario | Vitest | Dominio, validaciones Zod, utilidades, i18n, tokens, lógica de exportación. | `tests/unit/` |
| Componentes | Vitest + Testing Library | Renderer, formularios, estados, teclado, temas. | `tests/components/` |
| Integración | Vitest + SQLite temporal | Esquema, migraciones, consultas, FTS5, backups, importación. | `tests/integration/` |
| E2E | Playwright Electron | Arranque, ventana, flujos críticos, temas, accesibilidad. | `tests/e2e/` |
| Manual | Checklist | Instalación, actualización, desinstalación y percepción visual. | Task file |

`tests/unit/`, `tests/components/`, `tests/integration/` y `tests/e2e/` existen y
están en verde desde #70. La base de Vitest llegó con M0-02 a M0-08; Testing
Library, Playwright Electron y axe se incorporaron con el arranque de pruebas
(M0-10, #70).

### 2.1 Ejecución por issue y por lote

- **Por issue:** typecheck, lint, formato, unitarios, componentes, integración y
  el spec E2E del flujo afectado (`pnpm test:e2e -- tests/e2e/<spec>`).
- **Por lote:** la suite E2E completa (`pnpm test:e2e`) se ejecuta una vez antes
  de fusionar el lote en `dev`, no en cada issue. El resultado se anota en el
  task file que abre el lote.
- **Matriz de UI:** 1024/1280/1600, Claro/Oscuro y axe viven en `design-v2`,
  `visual-audit`, `accessibility` y el spec de la función; si el spec cubre la
  pantalla, no se repite a mano.
- **Specs inestables:** se cuarentenan con una issue y no bloquean tareas
  ajenas; se confirman en aislamiento antes de declararlos externos.

## 3. Qué se prueba en cada área

### 3.1 Dominio y datos

- Validaciones Zod de entidades, relaciones, mapas, escenas y ajustes.
- Reglas de integridad: relación sin origen igual a destino, tipos del sistema
  no editables, assets referenciados.
- Búsqueda FTS5: coincidencias, prefijos, acentos y reconstrucción.
- Exportación/importación: ida y vuelta, IDs, assets y manifiesto.

### 3.2 Migraciones, copias y preservación (implementado)

- Base nueva → `0000_init` + `0001_assets` + `0002_worlds` + `0003_entity_types`
  + `0004_entities` + `0005_relations` + `0006_search` + `0007_trash_versions`
  + `0008_world_description` + `0009_assets_world_fk` + `0010_maps` →
  `user_version` 11, tablas del sistema, `assets`, `worlds`, `activity_log`,
  `entity_types`, `entities`, `tags`, `entity_tags`, `entity_gallery`,
  `relation_types`, `relations`, `search_documents`, `entity_versions`,
  `assets_quarantine`, `assets_quarantine_references` y `maps`, y sin copia
  previa (justificado: no hay datos que preservar).
- Base existente en `0000` → esquema actual → `app_settings` intacto y tablas
  `assets`, `worlds`, `activity_log`, `entity_types`, `entities`, `tags`,
  `entity_tags`, `entity_gallery`, `relation_types`, `relations`,
  `search_documents`, `entity_versions`, `assets_quarantine`,
  `assets_quarantine_references` y `maps` creadas.
- Base existente en `0002` con mundos y actividad → `0003` a `0006`
  conservan sus filas, siembran los 18 tipos del sistema y crean las tablas de
  fichas, relaciones e índice de búsqueda.
- Base existente en `0003` con mundos y tipos personalizados → `0004` a `0006`
  conservan sus filas y crean las tablas de fichas, etiquetas, galería, tipos de
  relación, relaciones e índice de búsqueda.
- Base existente en `0004` con mundos, tipos y fichas → `0005` y `0006`
  conservan sus filas, crean las tablas de relaciones, siembran los 18 tipos del
  sistema y crean el índice de búsqueda.
- Base existente → migración → mismos datos y copia previa verificable.
- Base en `0008` con assets válidos y huérfanos → `0009`: filas y archivos
  válidos conservados, huérfanos en cuarentena, referencias auditadas, FK activa,
  `foreign_key_check` vacío y `user_version` 10; rollback y reaplicación.
- Base v10 con mundos, fichas, relaciones, assets y ajustes → `0010_maps`: copia
  `pre-migration`, filas conservadas columna a columna, tabla, índices, `CHECK`,
  vista y triggers FTS de mapas, `foreign_key_check` vacío y `user_version` 11;
  rollback deja v10 y la migración se reaplica.
- Journal válido, secuencia sin huecos, etiqueta sin traversal y checksum
  SHA-256 normalizado.
- Migración fallida → rollback del lote completo y modo seguro.
- Copia con manifiesto, tamaño, SHA-256 e integridad; fallo de copia → no se
  migra.
- Base ajena (tablas propias sin `schema_migrations`) → rechazo sin escritura.
- Versión de esquema superior → la app no escribe.
- Corrupción simulada → `integrity_check` falla, modo seguro y el archivo queda
  intacto.
- Restauración desde el diálogo de modo seguro → datos restaurados, copia
  pre-restauración creada y migraciones pendientes al relanzar.

Estos casos viven en `tests/integration/` y usan bases temporales en
`os.tmpdir()`.

### 3.3 IPC y seguridad

El IPC tipado está implementado desde #63 y el scaffold cubre el aislamiento del
renderer, la CSP, la navegación, los permisos y la red.

- Cada canal tiene esquema de entrada y salida.
- Un canal desconocido se rechaza.
- Un payload inválido devuelve un error tipado, no una excepción interna.
- El renderer no accede a `require`, `process`, `fs` ni `ipcRenderer`.
- El protocolo de assets rechaza rutas fuera de `assets/` (implementado, #66;
  detalle en 3.8).
- La importación rechaza ZIP con `..`, rutas absolutas y enlaces (implementado,
  #78; detalle en 3.20).
- CSP y navegación externa bloqueada.
- No hay secretos ni rutas absolutas en logs; el log de arranque es JSONL
  tipado y no incluye SQL, filas ni contenido.

### 3.4 UI y accesibilidad

Desde #65 hay una prueba unitaria estática del sistema de diseño,
`tests/unit/design-tokens.test.ts`, reescrita en #125 para la dirección v2 y
ampliada en #126 con los estilos del shell v2 (rail, barra superior, disparador
de la paleta y punto de actualizaciones). Lee los CSS reales, resuelve los
tokens de cada tema y calcula la tabla de contraste WCAG 2.2 §4.5 completa,
incluidas las parejas nuevas de superficie hundida, foco y marcas de entidad.
Además exige que solo
`palette.css` declare colores literales, que todas las referencias `var(--x)`
resuelvan a un token declarado, que `--paper`/`--ink` hayan desaparecido, las
escalas de texto, radios e iconos, la elevación sin contorno en tarjetas y
paneles, el deshabilitado sin opacidad, `prefers-reduced-motion`, la ausencia de
`!important` fuera del reset y la licencia OFL de Source Serif 4.

Desde #125, `tests/components/primitives.test.tsx` cubre botón de icono con
tooltip, menú `⋯` con teclado y foco, casilla, radio, panel, esqueleto, tarjeta,
diálogo y avisos; `tests/components/samples.test.tsx` monta el banco de muestras
completo con el catálogo real. Desde #126, `tests/components/shell.test.tsx`
cubre la navegación Inicio/Mundos, el plegado con nombres accesibles y tooltip,
la acción primaria única, el menú `⋯`, el disparador de la paleta y el título
truncado. Desde #127, `tests/components/home-page.test.tsx` cubre la mesa de
trabajo de Inicio y `tests/components/worlds.test.tsx` la marca procedural, la
portada y la fecha relativa de la tarjeta. Los archivos woff2, el texto OFL
replicado y los avisos de terceros
se comprueban en `design-tokens.test.ts` y en
`tests/unit/packaging/licenses.test.ts`; `scripts/check-build.mjs` verifica que
los dos woff2 viajan en el bundle con `@font-face` relativo y sin hosts remotos.

Tras la revisión de UI de #125, `tests/e2e/design-v2.spec.ts` mide en la ventana
real a 1024 px y en ambos temas el ancho y las líneas del tooltip, la colisión
de tooltip y menú con el borde derecho, el foco computado de la casilla inválida,
los objetivos de 28 px, el hover perceptible, las marcas de tipo separadas de su
etiqueta y el recorte dentro del diálogo; repite a 1280 y 1600 px con tooltip y
menú abiertos para comprobar que no desbordan. `design-tokens.test.ts` añade las
parejas de deshabilitado y peligro, la distinción de `--disabled-surface` y la
prohibición de `--muted` sobre `--selection`.

Desde #70, `tests/e2e/accessibility.spec.ts` ejecuta axe sobre el shell y, desde
#125, también sobre Muestras en los dos temas, y falla ante violaciones críticas
(detalle en 3.11). Desde #126 el shell se audita además con el rail plegado en
Claro y Oscuro, y Muestras se abre por su hash interno, no desde el rail. Desde
#127, `tests/e2e/worlds.spec.ts` ejecuta axe sobre Inicio en Claro y Oscuro y
falla ante violaciones `critical` o `serious`.

Desde #71, la internacionalización se prueba en `tests/unit/i18n/`: catálogo sin
hojas vacías, claves y parámetros tipados, `Intl` para fechas, números,
porcentajes, listas y plurales, y un recorrido del AST de JSX que falla si un
componente, página o el shell introduce un texto visible hardcodeado. Los
componentes leen el catálogo mediante `I18nProvider`, cubierto en
`tests/components/i18n-provider.test.tsx`.

Desde #133, la matriz visual de M1.5 está automatizada:
`tests/e2e/visual-audit.spec.ts` recorre 1024, 1280 y 1600 px × Claro/Oscuro las
seis pantallas de producto, sus estados vacíos o sin resultados, los siete
overlays y el banco de Muestras, con 98 registros (88 celdas de la matriz más 10
capturas extra). `pnpm test:audit` ejecuta solo esta matriz;
`tests/e2e/fixtures/audit.ts` siembra 12 mundos, 60 fichas (200 para rendimiento),
una ficha de 50.000 caracteres y un tipo personalizado en uso; y
`scripts/audit-report.mjs` regenera la parte B de
[`docs/diseno/auditoria-visual-issue-133.md`](../diseno/auditoria-visual-issue-133.md)
desde `test-results/e2e/audit/records.json`. Las capturas PNG no se versionan.
Por celda se comprueban el desbordamiento de `html`, `body`, `main` y del
contenedor, el contraste computado con WCAG 2.2 (64 pares de la lista cerrada del
contrato), axe, el recorrido de foco con orden DOM y objetivos de 28/32 px, el
movimiento reducido y el ruido de cajas; por vista se miden nodos DOM, tiempo de
montaje, long tasks y bloqueo. `tests/unit/design-noise.test.ts` bloquea cajas
heredadas, selectores muertos y residuos v1.

**Limitación declarada:** `loading` y `error` de las seis pantallas, la actividad
en carga y error, el error de tipos, los errores de relaciones y de guardado y el
error de sugerencias no se pueden provocar desde el renderer, porque
`window.worldCraft` está congelada por `contextBridge`. Su evidencia son las
pruebas de componentes (`home-page.test.tsx`, `worlds.test.tsx`,
`entities.test.tsx`, `entity-detail.test.tsx`, `search.test.tsx` y
`primitives.test.tsx`), y así queda registrado en la parte B del informe.

Sigue **pendiente** para #93 y #94: la auditoría final de accesibilidad con
revisión manual y lector de pantalla, los estados de sistema (modo seguro,
actualizaciones) fuera de la matriz de producto y la optimización fina de
rendimiento con 10.000 fichas. La revisión local conserva las capturas de la
parte B.

### 3.5 Rendimiento

Objetivos vigentes para el equipo de referencia; cada uno indica la issue que ya
lo cubre cuando aplica.

- Arranque en frío por debajo de 3 s en un equipo de referencia.
- Apertura de un mundo con 1.000 fichas sin bloquear la UI.
- Búsqueda con 10.000 documentos en menos de 150 ms (implementado en #76 con
  dataset sintético; la revisión de equipo y la optimización fina son M5-02,
  #94).
- Mapa con 2.000 features y grafo con 500 nodos con respuesta fluida. El spike
  M2-01 (#80) midió 500 features; las 2.000 siguen pendientes de medir en M2-02.
- Copia y exportación sin bloquear la ventana: las copias automáticas se crean
  antes de abrir la ventana y la restauración ocurre en el diálogo de modo
  seguro; las copias manuales y la exportación de M1 no deben bloquear la UI.
- Sin fugas evidentes al abrir y cerrar editor, mapa y grafo varias veces.
- Umbrales medidos por el arnés de #133 en la ventana real: Inicio ≤ 1.500 nodos
  y ≤ 1.000 ms de montaje; Mundos (12) y Mundo ≤ 3.000 nodos; Fichas con 200
  tarjetas ≤ 12.000 nodos y ≤ 2.000 ms; Ficha con 50.000 caracteres ≤ 10.000
  nodos y ≤ 2.000 ms; Búsqueda con 30 resultados ≤ 6.000 nodos. Solo bloquean un
  long task superior a 1 s o una congelación superior a 2 s; una métrica por
  encima del umbral sin congelación se registra como issue hija. El resultado de
  M1.5 queda en la parte B de
  [`docs/diseno/auditoria-visual-issue-133.md`](../diseno/auditoria-visual-issue-133.md).

### 3.6 Distribución (implementado, #68)

- El instalador NSIS 0.1.0 se genera con `pnpm dist` y se instala en
  `%LOCALAPPDATA%\Programs\World Craft` sin UAC ni registro en HKLM.
- Reinstalar y actualizar de 0.1.0 a 0.1.1 conserva la base, los assets y las
  copias de `userData`.
- Desinstalar elimina binarios y accesos directos y conserva
  `%APPDATA%\World Craft`; el aviso de datos conservados solo aparece en modo
  interactivo.
- `latest.yml`, el blockmap y `SHA256SUMS` coinciden con el instalador generado.
- La aplicación instalada arranca sin conexión; la comprobación de
  actualizaciones es manual y falla de forma controlada sin red.
- SmartScreen se documenta y el SHA-256 del instalador coincide con
  `SHA256SUMS`.
- La release pública y la actualización real contra GitHub Releases se prueban
  en M5; hoy el instalador es local.

### 3.7 Scaffold, persistencia y artefactos (implementado)

- **531 pruebas unitarias en verde (4 omitidas)** en `tests/unit/`: identidad y
  ventana mínima, opciones de seguridad de `BrowserWindow`, CSP de producción y
  desarrollo, resolución del renderer, guards de navegación/sesión/red, contrato
  y router IPC, API congelada del preload, validación de enlaces externos,
  journal, checksum, rutas de datos, UUIDv7, logger, lógica del aviso de modo
  seguro, tokens, contraste y licencia de fuentes del sistema de diseño, servicio
  de assets, copias (manifiesto, rutas de restauración, buckets, rotación y
  composición de modo seguro), instalador, actualizador, instancia única,
  licencias, mundos, tipos de entidad, fichas (descripción, esquemas IPC,
  handlers y tarjetas), relaciones (validación, esquemas, guardas y catálogo),
  vistas internas del shell (resolución de Muestras por hash), fechas relativas
  con `Intl.RelativeTimeFormat`, marca procedural de mundo, destino de
  «Continuar», preferencias de interfaz (contrato, validación y handlers) y
  guardarraíl de ruido del sistema de diseño (cajas, selectores muertos y
  residuos v1).
- **174 pruebas de componentes en verde** en `tests/components/`: botón nativo,
  botón de icono con tooltip, menú `⋯`, casilla, radio, panel, esqueleto,
  tarjeta, diálogo, avisos, pestañas, proveedor de i18n, tarjetas y formularios
  de mundo, ficha, diálogos de creación, creación rápida, panel de relaciones y
  diálogo de relación, el shell v2 (navegación, plegado, primaria, menú y
  paleta), la mesa de trabajo de Inicio, el hook de preferencias, el gestor de
  tipos (incluido el aviso de borrado bloqueado dentro de la confirmación) y el
  banco de muestras completo. Usan Testing Library y `jsdom`.
- **146 pruebas de integración en verde (1 omitida)** en
  `tests/integration/`:
  creación e idempotencia de la base, pragmas, migración inicial, versión
  adelantada, estado incoherente, archivo no SQLite, corrupción, log sin rutas,
  base ajena, checksum alterado, rollback del lote, preservación con copia,
  restauración manual heredada, fallo de copia, rollback de referencia, upgrade
  a `0001_assets`, `0003_entity_types`, `0004_entities` y `0005_relations`, CRUD,
  aislamiento, actividad y duplicado de mundos, CRUD, protección y transferencia
  de tipos de entidad, CRUD, validación, referencias, etiquetas, favoritos,
  galería, filtros y aislamiento de fichas, CRUD, etiquetas inversas,
  duplicados, simetría, aislamiento y papelera de relaciones, importación,
  protocolo, repositorio y purga con SQLite real, creación, verificación,
  restauración, rotación y restauración interrumpida de copias, preferencias de
  interfaz (persistencia, reset y preservación) y preservación de datos entre
  instalaciones.
- **Comandos.** `pnpm test` (unitarias, componentes e integración),
  `pnpm test:unit`, `pnpm test:components`, `pnpm test:integration`,
  `pnpm test:e2e`, `pnpm test:audit`, `pnpm db:check`, `pnpm verify:native`,
  `pnpm verify:build`, `pnpm dist:dir`, `pnpm dist`, `pnpm package:checksums` y
  `pnpm verify:package`.
- **Build.** `pnpm build` compila `out/main/index.cjs`, `out/preload/index.cjs` y
  `out/renderer/index.html`, y copia `drizzle/` a `out/main/drizzle`; no genera
  instalador.
- **Verificación.** `pnpm verify:build` comprueba la existencia y tamaño de los
  artefactos, que la CSP de producción va antes de los scripts, que no contiene
  `unsafe-*` ni URLs remotas, que el journal y todas las migraciones del build
  están copiados y que `better-sqlite3`, `drizzle-orm` y
  `sharp` están externalizados.
- **Nativo.** `pnpm verify:native` carga `better-sqlite3` y `sharp` en Node y
  Electron, comprueba SQLite 3.54.1 con FTS5 y que sharp genera y lee un WebP
  2×2. Se ejecuta en el job `package` de Windows desde #68.
- **Manual del scaffold.** DevTools sin `require` ni `process`, navegación
  externa bloqueada y arranque sin red. La comprobación visual de la ventana a
  1024, 1280 y 1600 px y de los dos temas la cubren los E2E de #70, #126 y la
  matriz de #133 (3.4); la revisión manual y la auditoría final de accesibilidad
  siguen en #93.
- **Pendiente.** Auditoría final de accesibilidad y revisión manual de todas las
  pantallas (#93). Los E2E de arranque, ventana, temas, axe del shell y la matriz
  visual de M1.5 están implementados en 3.4 y 3.11. El instalador, el asar y el
  actualizador ya están cubiertos en 3.6 y 3.10.

### 3.8 Assets locales (implementado, #66)

Unitarias en `tests/unit/assets/` y en `tests/unit/db/`:

- **URL y rutas:** gramática `asset|thumb + UUIDv7`, rechazo de query, hash,
  puerto, userinfo, hosts, segmentos extra, traversal, rutas absolutas, UNC,
  unidades de Windows, NUL, mayúsculas y UUID que no sean v7.
- **Contención:** `lstat`/`realpath` con symlinks y junctions de raíz, `worlds/`,
  `.tmp/`, `worlds/<worldId>` y `.tmp/<assetId>`; una raíz `assets/` enlazada
  fuera de `userData` se rechaza.
- **Formato:** detección por magic bytes de PNG, JPEG, WebP, GIF y AVIF; rechazo
  de SVG, BMP, TIFF, firmas truncadas y contenido arbitrario.
- **Importación:** publicación del WebP y la miniatura, compensación si falla el
  `INSERT`, no sobrescritura, rechazo por tamaño del WebP procesado, rechazo de
  mundo inválido y de origen sobredimensionado antes de leerlo, y log sin rutas
  ni identificadores.
- **Huérfanos y purga:** clasificación sin listar referenciados ni sus
  miniaturas, rutas corruptas contadas sin escribirse, token exacto, copia con
  manifiesto y checksums antes de borrar, aborto si la copia no verifica,
  idempotencia, anclas enlazadas, revalidación de un padre convertido en junction
  y recuperación desde la copia si el borrado falla.
- **Protocolo:** registro `standard`/`secure`/`stream` con `bypassCSP:false`,
  cabeceras seguras y longitud exacta, 400/403/404/413/415/500, MIME no admitido,
  archivo ausente y log del rechazo sin rutas.
- **Log y serialización:** JSONL con rotación a 256 KiB sin fallar si no se puede
  escribir; el mutex impide que una purga borre un asset en importación.

Integración en `tests/integration/assets/` con SQLite real:

- Importación completa con sharp: WebP, miniatura, dimensiones y hash; miniatura
  sin ampliar; JPEG con extensión falsa y HTML disfrazado rechazados; PNG
  truncado sin dejar archivos ni filas; EXIF/GPS eliminados y orientación
  aplicada; límites exactos de bytes, lado y píxeles; mismo contenido dos veces
  sin deduplicar; filas y archivos conservados al reabrir.
- Protocolo con filas reales: archivo y miniatura servidos, 404 para ID
  desconocido, 403 para traversal, mundo distinto y fila con ruta ajena, y 415
  para un MIME guardado no admitido.
- Repositorio: `insert`, `findById`, `listAll` y `count`, violaciones de los
  `CHECK` con código estable y persistencia al reabrir.
- Purga: referenciados conservados, copia verificable del huérfano, ausentes
  informados sin borrar, temporales purgados e idempotencia.
- Migración: `0000` → esquema actual conservando `app_settings`, `user_version`
  4, y tablas `assets`, `worlds`, `activity_log` y `entity_types`; rollback de
  referencia de `0003`, `0002`, `0001` y `0000`.

Las pruebas de symlink de archivo se omiten en Windows sin modo desarrollador
(EPERM); las junctions sí se ejecutan. Los residuales están en el
[ADR 0017](../adr/0017-assets-service-sharp-orphan-purge.md).

### 3.9 Copias, restauración y modo seguro (implementado, #67)

Unitarias en `tests/unit/backup/` y `tests/unit/safe-mode-recovery.test.ts`:

- **Manifiesto:** v2 válido, normalización de v1 como íntegro y sin assets,
  rechazo de motivos, versiones, hashes, campos desconocidos, manifiesto ausente
  o JSON inválido, y criterio de restaurabilidad (integridad `ok` y versión
  conocida).
- **Rutas de restauración:** aceptación de una carpeta real dentro de `backups/`,
  rechazo de una carpeta fuera, de la propia raíz, de un archivo, de NUL y de
  rutas inexistentes; en la composición, rechazo de una junction que escapa y
  reinicio tras restaurar.
- **Buckets:** día y mes locales, semana ISO del primer día del año, lunes del
  año ISO siguiente, años de 53 semanas y relleno con ceros.
- **Rotación:** conserva las más recientes, no caduca si la retención cubre
  todas, protege la copia más reciente global y la del propio motivo, admite
  retención cero sin borrar una protegida y conserva la candidata que deja de
  verificar.

Integración en `tests/integration/backup-create.test.ts`,
`backup-restore.test.ts` y `backup-scheduler.test.ts` con SQLite real:

- **Creación e inventario:** copia v2 verificable, lectura de una copia v1
  pre-migración, rechazo de bytes alterados o manifiesto manipulado, inventario
  ordenado con separación de válidas y corruptas, copia en bruto de una base
  corrupta con WAL/SHM y ausencia de copia si no hay base.
- **Restauración:** datos restaurados, base actual conservada, assets intactos,
  restauración sin base actual, rechazo de copia corrupta o de versión futura,
  rollback tras fallo de cada renombrado, recuperación de WAL/SHM/journal, no
  aplicar un WAL antiguo, migración al relanzar, lock vivo rechazado y obsoleto o
  ilegible recuperado, búsqueda de la copia más reciente, copia v1 de extremo a
  extremo y preservación de `.rollback` y `.restore.tmp` obsoletos.
- **Restauración interrumpida:** fallo tras archivar el `.rollback`, fallo de la
  copia, fallo del primer renombrado, reutilización del marcador pendiente,
  `DB_RESTORE_ROLLBACK_FAILED` con restos detectados por el arranque y ausencia
  de temporales tras una restauración correcta. Se comprueba que el arranque no
  crea una base vacía.
- **Programación y rotación:** creación de los tres buckets en el primer arranque
  sin duplicar, solo el diario al cambiar el día, solo el semanal al cambiar la
  semana ISO, rotación de diarias a 7 sin tocar corruptas, conservación de la
  única copia válida de un bucket, rotación de pre-migración a 5 sin tocar otros
  motivos, arranque que no se bloquea si una carpeta es un archivo, no repetir la
  rotación sin copia nueva, rotar pre-migración tras una copia aunque no haya
  buckets nuevos, bucket con copia corrupta que no cuenta, versión futura que no
  se poda como válida ni llena el bucket, y `pre-restore` que no se poda.

Los fixtures usan `os.tmpdir()` y rutas sintéticas; no se tocan datos reales ni
se incluyen rutas del desarrollador en logs o mensajes.

Pendiente antes de M1: endurecer el inventario y la rotación con `realpath` y
contención, y añadir una prueba de junction dentro de `backups/daily`.

### 3.10 Empaquetado, actualizador y preservación (implementado, #68)

**Unitarias de empaquetado** en `tests/unit/packaging/`:

- **Configuración de electron-builder:** `appId`, `productName`, versión 0.1.0,
  NSIS asistido, `perMachine:false`, `allowElevation:false`,
  `deleteAppDataOnUninstall:false`, acceso directo solo en Inicio, sin firma,
  `asarUnpack` de los módulos nativos, `npmRebuild:false`, `extraFiles` de
  licencias y avisos, `afterPack` que escribe `app-update.yml` en las builds
  `--dir` y poda los binarios que no son win32-x64.
- **Iconos:** el ICO contiene los 7 tamaños esperados y se genera desde el
  logotipo sin dependencias nuevas.
- **Licencias:** los 6 textos completos (`sharp`, `@img/sharp-win32`, `libvips`,
  GPL-3.0, `electron-updater` y `tiptap`) existen, tienen contenido y están
  enlazados desde `THIRD-PARTY-NOTICES.md`.

**Unitarias del actualizador** en `tests/unit/updates/` y
`tests/unit/single-instance.test.ts`:

- **Contrato:** fases, motivos, códigos de error y validación estructural del
  snapshot; una fase incoherente se rechaza.
- **Servicio:** no hay auto-check; la comprobación manual pasa por `checking` y
  termina en `up-to-date`, `available` o `error`; el timeout y el `epoch`
  descartan resultados tardíos; cancelar la comprobación vuelve a `idle`;
  cancelar la descarga vuelve a `available`; la instalación solo se acepta desde
  `downloaded`; las órdenes repetidas no rompen el estado; `dispose` cancela y
  limpia.
- **Red:** allowlist de `github.com`, `api.github.com` y subdominios de
  `githubusercontent.com`; rechazo de HTTP, credenciales, puertos no estándar y
  hosts ajenos; saneado de `x-user-staging-id`, `authorization`,
  `private-token` y `cookie`; permisos denegados.
- **Log:** eventos tipados, rotación a 256 KiB y ausencia de URLs, rutas,
  versiones y contenido.
- **Instancia única:** un segundo proceso no inicializa nada y el primero
  enfoca su ventana.

**Integración de preservación** en
`tests/integration/packaging/preservation.test.ts`:

- `userData` temporal con base, `app_settings`, un asset y una copia
  pre-migración; se calculan hashes, se aplica una migración de fixture y se
  simulan reinstalación y borrado de una carpeta de instalación temporal. La
  base, el asset y la copia siguen intactos y la migración no pierde filas.

**Verificación del paquete:**

- `pnpm verify:package` comprueba `app.asar`, `app.asar.unpacked` con solo
  `sharp-win32-x64` y `better-sqlite3` `win32-x64`, `app-update.yml` sin token ni
  `publisherName`, `latest.yml` con SHA-512 y tamaño, `SHA256SUMS` con instalador,
  blockmap y `latest.yml`, las licencias, el icono y `ProductVersion` 0.1.0.
- La sonda nativa del paquete con `ELECTRON_RUN_AS_NODE` carga `better-sqlite3` y
  `sharp` x64, confirma SQLite 3.54.1 con FTS5 y genera un WebP real.
- **Prueba manual:** `scripts/verify-install.ps1` instala en silencio, comprueba
  que no hay registro en HKLM, arranca la aplicación, reinstala o actualiza a
  otra versión, desinstala y compara hashes de `data`, `assets` y `backups` antes
  y después. Requiere `-AcceptInstallTest` y no se ejecuta en CI.
- **Evidencia real (2026-11-20):** instalación, reinstalación y desinstalación
  sin UAC, registro solo en HKCU, actualización 0.1.0→0.1.1 y **194 archivos de
  `userData` intactos**, incluidas las copias diarias creadas por los arranques
  de prueba. Instalador de 132.698.671 bytes con SHA-256
  `4F293749704FB9C35A24163E0DC8E2350C244CFE6FA6062350E86C0B91DE53BF`;
  `latest.yml` 0.1.0 con SHA-512
  `Pp8LkuckrEIAIPqJr+SxFrUyva1cT6ppx86YSBxPhGRkciG4sfQuOioecEXavvUuqOZ97Qu675Eurl1fZD+8Fg==`
  y `SHA256SUMS` con instalador, blockmap y `latest.yml`.

**CI:** el job `package` corre en `windows-latest` con `verify:native`, `dist`,
`verify:build`, `package:checksums` y `verify:package --installer`; no publica ni
sube artefactos y **sigue sin ser required hasta M5**.

**Residuales:** la actualización real contra GitHub Releases se prueba en M5; el
instalador y `latest.yml` van sin firma (ADR 0015); la cancelación de la
comprobación no aborta el socket; la auditoría completa de axe, temas y ventana
sigue en #93; el paso de `package` a required y la build de release de Windows
se abordan en M5.

### 3.11 Componentes y E2E (implementado, #70, #126 y #133)

**Componentes.** `pnpm test:components` ejecuta Vitest con `jsdom`, Testing
Library y `@testing-library/jest-dom` sobre `tests/components/`. El setup
(`tests/setup/components.ts`) extiende `expect` y limpia el DOM entre pruebas.
Los ejemplos cubren `Button` (nombre accesible, `onClick`, activación con
Enter/Espacio, `loading` con `aria-busy` y variantes) y `Tabs`
(tablist/tab/tabpanel, flechas, Inicio/Fin y clic). Las pruebas se typechequean
con `tsconfig.tests.json`, que añade DOM y JSX sin relajar `tsconfig.node` ni
`tsconfig.web`.

**E2E.** `pnpm test:e2e` compila con `pnpm build` y ejecuta Playwright Electron
en `tests/e2e/` (en serie, un worker, timeout de 60 s).
`tests/e2e/fixtures/electron-app.ts` crea una carpeta en `os.tmpdir()`, la pasa
como `--user-data-dir`, redirige `APPDATA` y `LOCALAPPDATA` a subcarpetas del
temporal, comprueba que `app.getPath('userData')` cae exactamente ahí, cierra la
aplicación y borra la carpeta. Una fuga de aislamiento detiene la prueba: no se
leen ni escriben `%APPDATA%`, la base, los assets ni las copias del usuario.

- **Shell:** identidad, ventana visible con mínimo 1024×700, carga del
  renderer desde `file://`, navegación **Inicio/Mundos** con `aria-current`
  (Mundos también en mundo, fichas y ficha), rail sin lema ni versión y
  conmutación de los dos temas.
- **Shell v2 (#126):** el rail plegado mide 64 px y no desborda a 1024 px; la
  barra superior mide 56 px; hay una sola acción primaria por vista y estado (con
  cero mundos manda el estado vacío); el menú `⋯` funciona con flechas,
  `Inicio`, `Fin`, `Enter` y `Escape`, y devuelve el foco al disparador; los
  iconos de actualizaciones (con tooltip y punto cuando hay versión) y de tema
  (sol/luna) son accesibles; el enlace de salto enfoca el contenido sin cambiar
  el hash ni la vista; **Muestras** solo se abre por `#/internal/samples` y la
  URL se limpia al salir; `Ctrl+K` abre la paleta desde el disparador de la
  barra.
- **Ventana:** a 1024, 1280 y 1600 px no hay scroll horizontal de página
  (`scrollWidth <= clientWidth` en `html` y `body`) con un nombre de mundo largo
  y con el contenido largo de la página de Muestras abierta por su hash interno.
- **Accesibilidad:** se inyecta `axe-core` con `page.evaluate` (no está sujeto a
  la CSP) y se ejecuta sobre el documento en Claro y Oscuro. Se falla ante
  violaciones `critical`; las `serious` se anotan para #93. Una prueba negativa
  con un `img` sin `alt` confirma que la aserción detecta `image-alt` crítico y
  no es vacía. No se usa `@axe-core/playwright` porque necesita
  `browserContext.newPage()`, que el contexto de Electron no admite
  (`Target.createTarget: Not supported`).
- **Matriz visual y ruido (#133):** `tests/e2e/visual-audit.spec.ts` recorre seis
  pantallas, sus vacíos o filtros sin resultados, siete overlays y Muestras en
  1024/1280/1600 px × Claro/Oscuro; cada celda deja una entrada en
  `records.json` con captura local (no versionada), overflow, contraste, axe y
  foco, y cada vista mide rendimiento. `pnpm test:audit` ejecuta solo esta
  matriz y `scripts/audit-report.mjs` regenera la parte B del informe. Los
  estados `loading` y `error`, no inyectables con la API del preload, se cubren
  en componentes (3.4). `tests/unit/design-noise.test.ts` es el guardarraíl
  estático de cajas heredadas, selectores muertos y residuos v1.
- **Sin red:** los E2E no descargan navegadores ni hacen peticiones externas.

**Fixtures y helpers.** Las pruebas de integración reutilizan
`tests/integration/helpers/temp-db.ts` y `temp-assets.ts`; la ventana y el
`userData` temporal viven en `tests/e2e/fixtures/electron-app.ts`, la auditoría
en `fixtures/axe.ts`, la semilla y las mediciones de la matriz visual en
`fixtures/audit.ts` y la apertura de Muestras por hash interno en
`fixtures/internal-view.ts`. Todo usa `os.tmpdir()` y se borra al terminar.

### 3.12 Mundos: CRUD, dashboard y aislamiento (implementado, #72)

- **Unitarias:** `tests/unit/worlds/slug.test.ts` cubre acentos, recorte,
  rechazo de nombres sin letras, normalización de slugs, sufijos y límite de
  longitud. `validation.test.ts` cubre nombre, resumen, descripción con saltos
  de línea, deduplicación de géneros, límites e idiomas. `schemas.test.ts`
  comprueba que los esquemas IPC rechazan propiedades extra, IDs que no son
  UUIDv7, idiomas no admitidos, exceso de géneros y límites de longitud.
- **Integración:** `tests/integration/worlds/service.test.ts` usa una base real y
  un reloj/ID deterministas para probar creación normalizada y actividad, slugs
  únicos, renombrado estable, actualizaciones sin cambios, duplicado sin
  compartir identidad ni portada, archivo/restauración, borrado lógico, orden de
  la lista, límites de actividad, validación y preservación al reabrir la base.
  El aislamiento se comprueba con dos mundos: cada consulta por `world_id` solo
  devuelve sus filas y la consulta global resuelve el nombre correcto.
- **Componentes:** `tests/components/worlds.test.tsx` cubre la tarjeta, el
  cambio Archivar/Restaurar, el formulario (nombre obligatorio, envío
  normalizado, límite de géneros y edición precargada), el diálogo de duplicado,
  la página de mundo (progreso, actividad y accesos previstos) y los filtros de
  la lista.
- **E2E:** `tests/e2e/worlds.spec.ts` recorre crear, editar, duplicar, archivar,
  restaurar y eliminar con confirmaciones; comprueba el foco al abrir y cerrar
  el diálogo con teclado y `Escape`; y revisa axe en los dos temas y la ausencia
  de scroll horizontal a 1024, 1280 y 1600 px con un nombre y un resumen sin
  espacios.
- **Migración:** `0002_worlds` conserva `app_settings` y `assets`, crea `worlds`
  y `activity_log` (con `user_version` 3; 4 al aplicar `0003_entity_types`, 5 con
  `0004_entities` y 6 con `0005_relations`),
  índices para la lista y el feed global
  de actividad, y tiene rollback de referencia probado. La atomicidad de cada
  mutación con su actividad se prueba con un trigger temporal que fuerza un fallo
  en `activity_log` y comprueba que el mundo no queda escrito a medias.

### 3.13 Tipos de entidad y campos personalizados (implementado, #73)

- **Unitarias:** `tests/unit/entity-types/catalog.test.ts` comprueba los 18 tipos,
  IDs UUIDv7 únicos, iconos y colores admitidos y que todas las plantillas validan.
  `fields.test.ts` cubre los cinco tipos de campo, claves repetidas, opciones
  duplicadas, rangos invertidos, propiedades desconocidas, límites y los errores
  de valor por `fieldKey`. `keys.test.ts` cubre slugs, claves reservadas y
  deduplicación; `schemas.test.ts`, los payloads IPC estrictos; y
  `handlers.test.ts`, la traducción de la protección del sistema a
  `INVALID_INPUT` y la delegación de los cinco canales.
- **Integración:** `tests/integration/entity-types/service.test.ts` usa una base
  real con reloj e IDs deterministas para probar la lista de sistema y
  personalizados, creación normalizada, claves explícitas y generadas, protección
  de los tipos del sistema, aislamiento entre dos mundos, actualización y borrado,
  duplicación de tipos del sistema y propios, exportación e importación
  versionadas, colisiones y rechazo atómico de un bloque inválido, copia de tipos
  al duplicar un mundo, borrado lógico con `deleted_at`, conservación tras el
  borrado del mundo y comparación exacta entre el catálogo en código y el seed de
  la migración.
- **Migración:** `0003_entity_types` crea la tabla con sus `CHECK`, índices
  único por mundo, único parcial del sistema y de lista, siembra 18 filas con
  `created_at` fijo y deja `user_version` en 4 (5 al aplicar `0004_entities` y 6
  con `0005_relations`).
  La prueba de preservación migra una base en `0002` con mundos y actividad y
  confirma que no se pierde ninguna fila. El rollback de referencia deja
  `user_version` en 3 y elimina solo `entity_types`.
- **Sin UI en esta issue:** la gestión visual de tipos y las fichas llegan con
  #74, así que no hay nuevas comprobaciones de ventana, temas, axe o E2E visual.

### 3.14 Fichas, galería, etiquetas y favoritos (implementado, #74)

- **Unitarias:** `tests/unit/entities/description.test.ts` cubre el documento
  válido, el texto plano, la normalización a `null`, los nodos y enlaces fuera
  de la lista cerrada y el límite de texto. `schemas.test.ts` valida los
  payloads IPC de fichas, etiquetas y assets, las propiedades extra, los UUID y
  los valores inválidos. `handlers.test.ts` cubre la delegación de los diez
  canales nuevos, la traducción de errores de dominio y el selector nativo.
- **Integración:** `tests/integration/entities/service.test.ts` usa una base
  real con reloj e IDs deterministas para probar CRUD con todos los campos,
  validación de obligatorios, selección, referencias del mismo mundo y tipo,
  descripción inválida, enlaces internos rotos o de otro mundo, aislamiento de
  fichas, tipos, etiquetas y assets,
  búsqueda por nombre, alias, resumen y descripción, filtros, favoritos, borrado
  lógico con la clave reservada, bloqueo de borrado de tipos con fichas y
  creación idempotente de etiquetas. `tests/integration/assets/service.test.ts`
  cubre la lista de imágenes por mundo, la ausencia de rutas y el rechazo de un
  mundo inexistente o en papelera.
- **Migración:** `0004_entities` crea `entities`, `tags`, `entity_tags` y
  `entity_gallery` con sus `CHECK`, FKs e índices, y deja `user_version` en 5.
  La prueba de preservación migra una base en `0003` con un mundo, un tipo
  personalizado y `app_settings`, y confirma que no se pierde ninguna fila. El
  rollback de referencia deja `user_version` en 4 y elimina solo esas tablas.
- **Componentes:** la tarjeta de ficha, el diálogo de creación y la creación
  rápida comprueban etiquetas, favorito, validación y payloads.
- **E2E:** `tests/e2e/entities.spec.ts` crea una ficha, comprueba autoguardado,
  alias, descripción, etiqueta, favorito, búsqueda y filtros, importa una imagen
  con el diálogo nativo y verifica miniatura `wc-asset://thumb` e imagen principal
  `wc-asset://asset`, inserta y abre un enlace interno, crea una segunda ficha de
  otro tipo desde la acción **Nueva ficha** de la vista de mundo, abre
  **Gestionar tipos** desde el menú `⋯` de Fichas, mueve una ficha a la papelera
  desde el `⋯` de su página con confirmación y retorno de foco, y repite
  1024/1280/1600 px con nombre, resumen, alias, etiqueta y descripción largos.
  Ejecuta axe en lista, ficha, diálogo de creación y gestor de tipos en ambos
  temas, sin violaciones críticas ni graves.

### 3.15 Relaciones tipadas y backlinks (implementado, #75)

- **Unitarias:** `tests/unit/relations/validation.test.ts` cubre nombres,
  etiquetas vacías, claves, unicidad, fuerza, metadatos y filtros;
  `schemas.test.ts` valida los payloads IPC de relaciones y tipos, las
  propiedades extra, la fuerza, los metadatos y el reemplazo completo al
  actualizar; `catalog.test.ts` comprueba los 18 tipos del sistema, sus IDs,
  claves y simetría; `handlers.test.ts` cubre la delegación y la traducción de
  errores de dominio a `INVALID_INPUT`.
- **Integración:** `tests/integration/relations/service.test.ts` usa una base
  real con reloj e IDs deterministas para probar creación de aristas, etiquetas
  directa e inversa, backlinks por ficha, sobrescritura de etiquetas, edición,
  eliminación, duplicados exactos e invertidos, autorreferencias, aislamiento de
  origen, destino y tipo por mundo, fichas en papelera, CRUD de tipos
  personalizados, protección de los tipos del sistema, persistencia tras cerrar
  y reabrir la base, y coincidencia literal entre el catálogo y el seed.
- **Migración:** `0005_relations` crea `relation_types` y `relations` con sus
  `CHECK`, FKs e índices, siembra los 18 tipos de relación y deja `user_version`
  en 6. La prueba de preservación migra una base en `0004` con un mundo, un tipo
  y una ficha, y confirma que no se pierde ninguna fila. El rollback de
  referencia deja `user_version` en 5 y elimina solo esas tablas.
- **Componentes:** `tests/components/relations.test.tsx` comprueba la etiqueta
  directa, la inversa, la navegación, la edición, la confirmación de borrado y el
  payload del diálogo de creación.
- **E2E:** `tests/e2e/entities.spec.ts` crea una relación, comprueba el backlink
  con la etiqueta inversa, navega entre las dos fichas, rechaza un duplicado,
  crea un tipo personalizado y ejecuta axe en ambos temas.

### 3.16 Búsqueda global y paleta de comandos (implementado, #76)

- **Unitarias:** `tests/unit/search/` cubre tokenización, diacríticos, prefijos,
  construcción del `MATCH`, Levenshtein, selección de expansiones, esquemas IPC,
  handlers y guardas de la API; la prueba de i18n comprueba el catálogo nuevo.
- **Integración:** `tests/integration/search/service.test.ts` usa una base real
  para comprobar indexación de mundos, fichas y relaciones, prefijos, acentos,
  errores tipográficos, filtros combinados, edición, borrado lógico,
  restauración, borrado físico, relaciones con extremos en papelera,
  reconstrucción del índice, recientes, favoritos y 10.000 fichas por debajo de
  150 ms. `migrations.test.ts` prueba la migración `0006` desde `0005` con
  preservación y el rollback de referencia.
- **Componentes:** la página de búsqueda comprueba resultados resaltados,
  filtros, navegación por flechas, términos aproximados y recientes/favoritos; la
  paleta comprueba combobox/listbox, Enter, filtrado de comandos, resultados
  rápidos, el error de la búsqueda y el desplazamiento de la opción activa.
- **E2E:** `tests/e2e/search.spec.ts` crea un mundo y dos fichas, busca desde la
  paleta y la página, comprueba prefijo y error tipográfico, filtros, recientes y
  favoritos, que `Ctrl+K` no se abre en un campo ni con un diálogo modal, la
  reconstrucción del índice y la apertura de resultados; repite 1024/1280/1600 px
  y ejecuta axe en ambos temas sin violaciones críticas ni graves.

### 3.17 Inicio como mesa de trabajo y tarjetas de mundo (implementado, #127)

- **Unitarias:** `tests/unit/i18n/formats.test.ts` cubre
  `formatRelativeTime` con reloj inyectable: «ahora» con menos de 45 s, recorte
  de fechas futuras, minutos, horas, días, semanas, meses, años y aceptación de
  `Date`, número y cadena ISO. `tests/unit/world-mark.test.ts` fija la
  determinación por `id`, los vectores de control, la cobertura de los 4 motivos
  y 4 tonos y la cadena vacía. `tests/unit/recent-location.test.ts` cubre
  `resolveContinueTarget`: sin destino, mundo ausente, mundo, ficha con nombre
  conocido, ficha aún sin cargar y no mutación.
- **Componentes:** `tests/components/home-page.test.tsx` verifica el orden
  «Continuar» → «Mundos recientes» → «Actividad reciente», la ausencia de
  contadores y accesos rápidos, el límite de cinco filas, «Ver todos los mundos»
  solo con más de cinco, cinco entradas de actividad, «Continuar» con mundo y
  con ficha, el texto de reserva, la omisión sin destino, la carga con
  `aria-busy`, `role="status"` y tres esqueletos, el error con reintento y la
  única primaria del estado vacío. `tests/components/worlds.test.tsx` cubre la
  marca procedural (`data-motif`, `data-tone`, `aria-hidden` y sin texto), la
  miniatura de portada, el `<time>` relativo con `dateTime` y `title`, y el menú
  con Archivar/Restaurar.
- **E2E:** `tests/e2e/worlds.spec.ts` comprueba «Continuar» con el último mundo,
  su conservación al recargar (persistida desde #132), la reanudación de una
  ficha, la limpieza al eliminar el mundo recordado y el menú de la tarjeta con
  flechas, `Fin`, `Escape` y retorno de foco. Recorre Inicio con un nombre de 90
  caracteres, un resumen de 279 y 8 géneros a 1024, 1280 y 1600 px × rail
  expandido/plegado × Claro/Oscuro (12 combinaciones) sin scroll horizontal, y
  ejecuta axe WCAG 2.1 A/AA en Inicio en ambos temas sin violaciones `critical`
  ni `serious`.
- **Sin datos nuevos en #127:** la memoria de «Continuar» vivía en React y no se
  persistía. Desde #132 el destino se guarda en `app_settings`; la cobertura de
  esa persistencia está en §3.18.

**Comandos y recuento (equipo de referencia, 2026-11-21).** `pnpm test` ejecuta
447 unitarias (4 omitidas), 87 de componentes y 134 de integración en verde (1
omitida); `pnpm test:e2e` compila y ejecuta 42 pruebas. Los E2E son Windows-only,
igual que la aplicación. El recuento vigente tras #132 está en §3.18.

### 3.18 Preferencias de interfaz persistentes (implementado, #132)

- **Unitarias.** `tests/unit/preferences/contracts.test.ts` fija los valores por
  defecto, los límites 280–360 con redondeo, la fusión de parches sin mutación y
  las guardas estrictas de forma. `validation.test.ts` cubre la lectura tolerante
  por clave —JSON roto, tipo erróneo, ancho fuera de rango y clave desconocida—
  sin reparar ni reescribir, y el rechazo del parche vacío o con claves extra.
  `handlers.test.ts` y `tests/unit/ipc-registry.test.ts` comprueban los tres
  canales y los errores estables.
- **Integración.** `tests/integration/preferences/service.test.ts` prueba sobre
  SQLite real: escritura de solo lo que cambia, `updated_at`, transacción,
  `recentLocation: null` que borra la fila, reset por prefijo `ui.*` sensible a
  mayúsculas, claves no-UI, `UI.foo`, `uix` y `locale` intactas, y preservación de
  mundos, fichas, assets, relaciones, copias y `schema_migrations`.
- **Componentes.** `tests/components/preferences.test.tsx` cubre el hook: snapshot
  inicial, actualización optimista, tema aplicado en el mismo evento, adopción de
  la respuesta canónica, descarte de respuestas viejas y estado de sesión intacto
  ante un fallo.
- **E2E de reinicio.** `tests/e2e/preferences.spec.ts` cierra y vuelve a abrir la
  aplicación con tema Oscuro, rail plegado, panel oculto o a 360 px y solo una
  sección abierta: comprueba `data-theme` en el primer documento, el fondo de
  ventana, el rail de 64 px sin animación, la ausencia de destello, el panel y las
  secciones persistidos y «Continuar» con el último mundo o ficha. La caída a
  defectos con un valor inválido se cubre en las unitarias y la integración.
- **Reset seguro.** El mismo E2E invoca `window.worldCraft.preferences.reset` y
  verifica que se adopta en caliente, que vuelve a los defectos y que el mundo y
  la ficha siguen intactos, sin control visible ni texto nuevo. La integración
  añade la preservación de copias, claves ajenas y `schema_migrations`.
- **Modo seguro.** La cobertura de integración confirma que la lectura devuelve
  defectos, la escritura falla y el tema validado se aplica al cromo sin simular
  una persistencia inexistente.
- **Ventana y temas.** La matriz 1024/1280/1600 px × Claro/Oscuro con rail
  expandido y plegado, panel a 360 y cerrado, no produce scroll horizontal; a
  1024 px el panel se apila sin aplicar el ancho guardado y al volver a 1280 px
  recupera 360. axe no reporta violaciones `critical` ni `serious`.
- **Recuento verificado al cerrar #132:** 518 unitarias (4 omitidas), 171 de
  componentes, 146 de integración (1 omitida) y 53 E2E en verde.

### 3.19 Papelera y versiones de contenido (implementado, #77)

- **Migración.** `0007_trash_versions` se aplica sobre una base `0006` con mundo,
  tipo personalizado, fichas, etiquetas, galería, relaciones y búsqueda: conserva
  las filas, los assets y el índice, crea `entity_versions` y los índices de
  papelera, deja `user_version` 8 y ejecuta el rollback de referencia.
- **Papelera.** Listado por cursor de los grupos con mundo y tipo de origen (mapas incluidos desde #153);
  restauración de mundo, ficha y tipo con `world-in-trash`, `type-unavailable`,
  `already-restored` y `not-found`; purga de ficha, tipo y mundo en orden, con
  `activity_log` primero, y vaciado con contadores y tipos en uso omitidos. La
  copia `pre-purge` se verifica; un fallo de copia no borra nada. Las filas y los
  archivos de `assets` siguen intactos y no se purga contenido vivo.
- **Versiones.** Ráfaga de 5 minutos que guarda el estado saliente; sin cambios o
  con saliente vacío no se crea versión; poda por número (20) y antigüedad (90
  días) sin tocar la más reciente, las manuales ni las de restauración; 50
  manuales con etiqueta; restaurar conserva el estado actual como `restore`;
  cascade al purgar y ficha en papelera sin historial.
- **Seguridad e IPC.** Los 7 canales nuevos están en la allowlist, con Zod
  estricto, literales de confirmación, guardas en el preload y servicios
  `unavailable` en modo seguro.
- **UI y accesibilidad.** Papelera con tres secciones, estados de carga, error y
  vacío, **Cargar más**, diálogos destructivos con casilla obligatoria en el
  vaciado y foco devuelto; historial con origen, fecha, etiqueta y vista previa.
  axe sin errores críticos y matriz 1024/1280/1600 px en ambos temas.
- **E2E.** Borrar una ficha, verla en la papelera, restaurarla, editar la
  descripción, guardar y restaurar una versión, volver a borrarla, purgarla con
  confirmación y comprobar la copia `pre-purge`; segundo recorrido con el orden
  mundo → ficha.
- **Recuento verificado al cerrar #77:** 557 unitarias (4 omitidas), 188 de
  componentes, 158 de integración (1 omitida), build y `verify:build` en verde;
  E2E de papelera y auditoría visual 9/9.

### 3.20 Exportación e importación de mundos (implementado, #78)

- **Unitarias (15 archivos en `tests/unit/transfer/`).** Contratos y guardas;
  política cerrada de rutas (mayúsculas, `..`, absolutas, UNC, ADS, nombres
  reservados y UUIDv7); esquema del manifiesto y de `world.json`; recuentos,
  avisos y `verifyManifestFileSet`; remapeo de enlaces, referencias, galería,
  portada e imagen principal; plan de importación, IDs y slug; lector y escritor
  ZIP con límites y cancelación; protocolo principal-worker; coordinador con
  `utilityProcess` simulado; diálogos nativos y saneado del nombre; esquemas y
  handlers IPC; API del preload; y reducer del diálogo.
- **Integración (3 archivos en `tests/integration/transfer/`).**
  - **Exportación:** solo contenido vivo con assets; determinismo con el mismo
    reloj; lectura desde una conexión de solo lectura; verificación de checksum
    de `world.json`; aborto y limpieza del `.partial` si falta un asset o el hash
    no coincide; rechazo de un mundo en papelera; cancelación previa sin
    archivos; preflight de espacio con destino existente; ZIP muy comprimible
    aceptado al verificar la exportación propia.
  - **Importación:** round-trip de fichas, tipos, etiquetas, relaciones, versiones
    e imágenes; IDs regenerados y referencias remapeadas; mundo existente
    intacto; sufijos de slug; etiquetas que solo difieren en mayúsculas;
    cancelación en lectura, extracción y preparación; `saving` no cancelable;
    rollback antes del commit; límites inyectados; traversal; enlaces
    simbólicos y junctions; nombres reservados; entradas cifradas; rutas
    absolutas y separadores `\`; duplicados; ZIP truncado; asset que no es WebP;
    checksum incorrecto; `world.json` alterado con el mismo tamaño; manifiesto
    con `schemaVersion` 9 rechazado y 7/8 aceptados; `plan.json`
    con ruta, tamaño y validación antes de leer; rutas preparadas fuera de los
    temporales sin leer ni borrar fuera; falta de espacio antes de extraer; modo
    seguro; slug declarado ya ocupado sin mundo parcial.
  - **Limpieza:** vaciado de `imports/.tmp`, `exports/.tmp` y `assets/.tmp` sin
    tocar `assets/worlds`; staging interrumpido; carpetas inexistentes o vacías.
- **Importación v4 (2C-b, #187).** `tests/unit/transfer/plan.test.ts` cubre el
  plan v1–v4, `bounds` obligatorio `null`, `featureCount` por operaciones,
  remapeo de IDs sin mutar el documento y plan compacto; y
  `tests/integration/transfer/import.test.ts` cubre el round-trip de un paquete
  v4 exportado con 2C-a (documento, canvas, capas, operaciones, semillas,
  anotación, estilo, miniatura y assets), el rechazo de `bounds` no nulo, el
  paquete mixto manifiesto 3 + mundo 4 y la regresión v1/v2/v3. 126 unitarias
  de transferencia y 72 de integración en verde; sin E2E en esa rebanada porque
  no había UI nueva; el editor raster llega con #190.
- **Componentes (`tests/components/transfer.test.tsx` y
  `transfer-hook.test.tsx`).** Estados `running`, `cancelling`, `exported`,
  `imported` y `failed`; fase, progreso determinado e indeterminado, avisos,
  recuentos, `slugAdjusted`, reintento, cancelación rechazada, foco inicial y
  retorno al disparador, `Escape` bloqueado durante la operación, contenido
  largo, ambos temas y axe sin errores críticos.
- **E2E (`tests/e2e/transfer.spec.ts`).** Exportación real desde el menú del
  mundo con imágenes y contenido variado; inspección del ZIP (manifiesto,
  `world.json`, assets y checksums); importación en una instalación/perfil con
  datos previos; comprobación de fichas, tipos, etiquetas, relación, versión e
  imágenes; preservación del mundo previo; avisos; error de formato; ZIP con
  traversal; matriz de 1024/1280/1600 px × Claro/Oscuro; contenido largo; axe con
  contraste en ambos temas; y `prefers-reduced-motion` con la barra
  indeterminada detenida. **E2E de transferencia: 1/1.**
- **Build y paquete.** `pnpm build` genera `out/main/transfer-worker.cjs`;
  `verify:build` exige el worker, comprueba que no importa Electron y que
  `yauzl`/`yazl` están externalizados; `verify:worker` carga SQLite y libvips en
  el utility process; `verify:package` y `pnpm test:unit` comprueban las
  licencias de `yauzl`, `yazl`, `pend` y `buffer-crc32`; `db:check` confirma que
  no hay migración nueva.
- **Recuentos finales al cerrar #78:** 671 unitarias (4 omitidas), 213 de
  componentes, 204 de integración (1 omitida) y E2E de transferencia 1/1;
  typecheck, lint, `db:check`, build, `verify:build` y `verify:worker` en verde.

### 3.21 Integridad de assets, cuarentena y purga (implementado, #116)

- **Migración y preservación.** `tests/integration/migrations/assets-world-fk.test.ts`
  siembra una base en `0008` con dos mundos (uno en papelera), portada, imagen de
  ficha, galería, assets válidos, assets huérfanos y archivos y miniaturas
  reales. Aplica `0009` con el journal real y comprueba: copia previa
  verificable; `user_version` 10; conservación columna a columna de las filas
  válidas; cuarentena de los huérfanos con `reason = 'world-missing'` y todos sus
  metadatos; referencias auditadas exactas (`worlds`, `entities` y
  `entity_gallery` con `position`); limpieza de portada, imagen y galería;
  `foreign_key_check` vacío; `integrity_check = ok`; FK e índices; `DELETE FROM
  worlds` bloqueado; borrado lógico permitido; `CHECK` de assets; y SHA-256 de
  todos los archivos intacto.
- **Runner.** `tests/integration/migrations/runner.test.ts` cubre lote válido con
  `foreign_keys = 1`, huérfano detectado antes del commit con reversión,
  migración que lanza con reversión y restauración de FKs, llamada dentro de una
  transacción rechazada y `0009` sobre base nueva sin cuarentena.
  `tests/unit/db/integrity.test.ts` prueba `checkForeignKeys` directo: lista
  vacía, normalización de una violación y rechazo de una fila malformada sin
  filtrar detalles.
- **Rollback y reaplicación.** El archivo
  `drizzle/rollback/0009_assets_world_fk.down.sql` se ejecuta sobre la base
  temporal: restaura las filas y las referencias auditadas, elimina las tablas e
  índices nuevos, deja `user_version` 9 y `foreign_keys = 1`; después `0009` se
  reaplica con el runner y vuelve a 10.
- **Cuarentena.** `tests/integration/assets/quarantine.test.ts` comprueba que
  `quarantineWorldAssets` mueve las filas del mundo con
  `reason = 'world-purged'` sin tocar metadatos y devuelve el recuento, y que
  `countQuarantine` devuelve ceros si faltan las tablas.
- **Referencias y FK.** `tests/integration/trash/asset-references.test.ts`
  enumera con `pragma_foreign_key_list` las tres FKs conocidas cuyo padre es
  `assets` y comprueba `countExternalAssetReferences` con varios mundos
  permitidos y el bloqueo correcto.
- **Purga.** `tests/integration/trash/service.test.ts` cubre purga de mundo con
  assets propios (cuarentena, archivos intactos, `foreign_key_check` vacío),
  `assets-in-use` desde portada, imagen de ficha y galería de otro mundo,
  referencias del propio mundo que no bloquean, vaciado con un mundo bloqueado y
  otro libre, dos mundos que se referencian entre sí (punto fijo), reversión por
  trigger y `purgeEntity`/`purgeEntityType` que no tocan assets ni cuarentena.
- **Huérfanos y recuentos.** Tras purgar un mundo, `planOrphanCleanup` clasifica
  el archivo y la miniatura en cuarentena como no referenciados y `purgeOrphans`
  solo los copia y borra con confirmación; `readDataCounts` devuelve
  `quarantine.assets` y `quarantine.references` correctos y ceros sin tablas.
- **Contratos.** `tests/unit/trash/contracts.test.ts` valida `assets-in-use` y
  rechaza motivos desconocidos; `tests/unit/data/contracts.test.ts` valida
  `DataCounts` con `quarantine`, claves exactas y números no negativos; los
  fixtures de API, handlers y servicio incluyen `quarantine`.
- **Componentes, temas y accesibilidad.** `tests/components/trash.test.tsx`
  cubre el error `assets-in-use`, el vaciado con `skipped > 0` sin «ya estaba
  vacía», el plural, el foco y `aria-live`; `data-settings.test.tsx` cubre el
  aviso con `references > 0` y su ausencia con 0, sin rutas. Ambos temas,
  1024/1280/1600, contraste AA, axe sin errores críticos y
  `prefers-reduced-motion`.
- **E2E.** `tests/e2e/assets-quarantine.spec.ts` siembra un perfil en esquema 9
  con un mundo en papelera, assets y archivos; arranca Electron, comprueba que
  abre con esquema 10, purga el mundo desde la Papelera, cierra y verifica que el
  mundo ya no existe, el asset está en cuarentena y el archivo sigue. La suite
  E2E de papelera se ejecuta sin regresiones; el cierre de #116 deja 76/76 E2E en
  verde.
- **Fixtures.** Los helpers que insertan assets siembran antes el mundo
  (`temp-assets.ts`, `store.test.ts`, `protocol.test.ts`,
  `preservation.test.ts` y las expectativas de versión actual); los fixtures
  históricos que se detienen antes de `0009` conservan `user_version` 9.

### 3.22 Laboratorio de mapas M2-01 (histórico, #80; retirado en #154)

El laboratorio interno `maps-spike` midió MapLibre, Terra Draw y la exportación
SVG/PNG antes de abrir el editor de mapas. Se abría solo con
`#/internal/maps-spike`, fuera del rail, la paleta, `lastView` y el manual. Su
veredicto y sus umbrales están en
[`docs/mapas/spike-m2-01.md`](../mapas/spike-m2-01.md) y en el
[ADR 0033](../adr/0033-spike-mapas-m2-01.md).

**#154 lo retiró por completo**: ya no existen la ruta, la página, los estilos,
el canal `mapsSpike:saveExport`, su entrada en la allowlist, el almacén
`userData/data/spike-maps` ni sus pruebas unitarias, de componentes, de
integración y E2E. Esta sección se conserva como referencia histórica del método
y de los umbrales; las pruebas vigentes del producto están en §3.23, §3.24 y
§3.25.

### 3.23 Mapas M2-02a: persistencia, CRUD y visor (estado en #153)

> **Nota:** esta sección conserva la evidencia de #153. En #154 el visor de solo
> lectura se sustituye por el editor y el documento/estilo pasan a v2; las
> pruebas descritas aquí se actualizan o se amplían en §3.24.

**Alcance.** Persistencia `0010_maps`, documento v1 y estilo v1, CRUD por mundo,
duplicado, miniatura, papelera, búsqueda, transferencia v3 y visor MapLibre de
solo lectura. **No cubre** el editor (#154), las herramientas avanzadas (#155),
los marcadores (#82) ni `map_entity_links`.

**Unitarias (`tests/unit/maps/`, 15 archivos).**

- `document`, `style` y `bounds`: Zod estricto, límites de 8 MiB/64 capas/2.000
  elementos/10.000 vértices, coordenadas, IDs y rechazo de JSON inválido.
- `geojson`: 5 MiB y 2.000 elementos; geometrías múltiples y `GeometryCollection`
  rechazadas con un código propio, distinto del de geometría no admitida; agujeros
  rechazados; coordenadas finitas y en rango.
- `remap`: IDs nuevos deterministas y referencias de capas.
- `contracts` y `handlers`: canales `maps:*`, validación, guardas del preload sin
  Zod y modo seguro.
- `viewer-*`: cámara, encuadre, capas, captura (960×540, tema y
  `preserveDrawingBuffer:false` en el mapa principal), paleta, marca, logs sin
  objetos de error y accesibilidad (teclado y anuncios).

**Componentes (`tests/components/maps.test.tsx`, 21 pruebas).** Tarjeta con
miniatura o marca procedural, descripción y acciones; diálogo de crear/editar con
validación y `name-taken`; duplicado; panel de capas visible y plegable; visor con
«Editar» previsto, placa de vacío, todas ocultas, captura pendiente y error;
lista con carga, recuento, vacío, error, paginación y foco; axe en estados de
error.

**Integración (`tests/integration/maps/` y suites relacionadas).**

- `migration.test.ts`: v10 con datos → `0010_maps` con copia `pre-migration`,
  preservación columna a columna, `CHECK`, vista y triggers FTS, índice
  sincronizado al crear/editar/borrar/restaurar y al borrar/restaurar el mundo,
  rollback deja v10 y reaplicación.
- `service.test.ts`: CRUD y cursor, duplicado con IDs nuevos, nombre ocupado,
  conflicto de revisión sin sobrescribir, documento inválido sin romper la
  lectura, mundo en papelera, miniatura como asset `kind: 'map'` sin tocar
  `revision`, modo seguro inerte.
- Papelera: cuarto grupo, restauración, purga con copia `pre-purge`, bloqueo por
  mundo en papelera y `name-taken` con homónimo vivo sin perder la fila.
- Búsqueda: alta, edición, borrado y restauración de mapas y de su mundo
  actualizan `search_documents`.
- Transferencia: round-trip v3 con mapas y miniaturas, límites, avisos
  `missing-map-thumbnail`, lectura v1/v2 y mundo existente intacto.

**E2E (`tests/e2e/maps.spec.ts`, 7/7).** CRUD, papelera, búsqueda y apertura del
visor; restauración de homónimo con aviso y foco; plegado del panel de capas;
«Mostrar todas» con el panel cerrado; visor con 502 elementos, capas, teclado,
ambos temas, miniatura y sin red/worker local; axe y capturas estables en lista y
visor; layout 1024/1280/1600 con nombre de 120 caracteres y descripción de 1.000.
Se suman papelera 2/2, transferencia 1/1, búsqueda 2/2 y accesibilidad 7/7.
En #154, `maps.spec.ts` se reescribió contra el editor y sigue en **7/7**; el
detalle actualizado está en §3.24.

**Rendimiento y offline.** El visor de 500 elementos mantiene la interacción sin
long tasks perceptibles y sin scroll horizontal; MapLibre se carga en un chunk
diferido (`lazy()`), el worker es local y no hay peticiones HTTP, teselas,
glifos ni sprites remotos. El E2E corta la red y comprueba que el mapa sigue
funcionando.

**Recuentos y residuales al cerrar #153.** 909 unitarias (5 omitidas), 335 de
componentes, 291 de integración (1 omitida), typecheck, lint, build,
`verify:build` y `db:check` en verde. Residuales aceptados: flake preexistente de
`tests/e2e/worlds.spec.ts` sobre la descripción enriquecida, axe de error de
lista sin `color-contrast` en jsdom, capturas locales en `test-results/qa-153/`
que `pnpm clean` elimina y miniaturas antiguas que el planificador de huérfanos
puede limpiar.

### 3.24 Mapas M2-02b: editor, capas y autoguardado (implementado, #154)

**Alcance.** Documento y estilo v2 con lectura v1; editor con banda de
instrumentos, capas, cinco geometrías, selección y vértices, duplicado, borrado,
historial, autoguardado y conflicto; exportación/importación GeoJSON, SVG y PNG;
y retirada del laboratorio `maps-spike`. **No cubre** etiquetas, snap, alineación,
medida, escala, leyenda, fondo raster, medición de 2.000 ni exportación a
extensión completa (#155), ni marcadores (#82). La **evidencia E2E de F7 está
disponible**, **QA da PASS** en la tercera pasada y **seguridad da PASS con
0 HIGH** en el re-chequeo.

**Unitarias (`tests/unit/maps/`).**

- `document-v2` y `style-v2`: documento/estilo v2, `locked`, estilo por capa,
  límites y migración de lectura v1 (`place`→`point`, `color`→`fill`/`stroke`,
  `strokeWidth`→`width`), rechazo de v3+ con
  `MAP_DOCUMENT_UNSUPPORTED_VERSION` y estado `invalid` sin vista de consulta, y
  rechazo de JSON inválido.
- `editor-document-ops`, `editor-apply`, `editor-geometry` y `editor-selection`:
  crear, renombrar, reordenar, ocultar, bloquear y eliminar capas; duplicar y
  borrar features; normalización de rectángulo/círculo a `Polygon`; selección
  por tolerancia y orden de capas; compatibilidad de herramienta con el tipo de
  capa.
- `editor-history` y `editor-autosave`: pila de 50 pasos y 32 MiB, descarte de
  la rama de rehacer, debounce de 1.200 ms, `maxWait` de 5.000 ms, una escritura
  en vuelo, reintentos 2/5/10 s, conflicto sin sobrescribir y `dispose`.
- `editor-shortcuts` y `editor-style`: atajos por contexto, exclusión de campos
  y diálogos, `Intro` para terminar el borrador, ausencia de atajo para quitar
  el último vértice, agrupación de cambios de estilo en 600 ms y pintura
  MapLibre con una fuente y tres capas.
- `editor-export-plan`, `svg-export`, `export-service` e `import-service`:
  GeoJSON de capas visibles con `worldCraftLayerId`, SVG determinista sin
  etiquetas, plan PNG `clamp(1920, 2×CSS, 4096)`, validación de firma/raíz,
  escritura atómica, cancelación sin escritura, límites 8/16/32 MiB e
  importación atómica de 5 MiB/2.000 elementos, incluida la separación entre
  `MAP_GEOJSON_MULTI_GEOMETRY` y `MAP_GEOJSON_UNSUPPORTED_GEOMETRY`.
- `editor-terra-draw`: solo la feature activa vive en Terra Draw y se restaura
  al confirmar, cancelar o deseleccionar.
- Se actualizan `document`, `style`, `geojson`, `remap`, `contracts` y
  `handlers` para v2 y para los canales `maps:export` y `maps:importGeoJson`.

**Componentes (`tests/components/`).**

- `map-editor-view.test.tsx` y `map-editor-page.test.tsx`: banda de instrumentos,
  panel de capas y propiedades, aviso de capa activa oculta o bloqueada, barra
  de estado, estados de guardado, banner de conflicto, diálogos de capa, de
  exportación y de salida, importación directa con sus errores, atajos y axe.
- `maps.test.tsx` se actualiza para la lista y los diálogos de datos sin el
  visor de solo lectura ni «Editar» previsto.

**Integración.**

- `tests/integration/maps/service.test.ts`: guardado v2 con revisión, conflicto,
  lectura de v1, duplicado que conserva `locked` y `style`, miniatura intacta y
  modo seguro inerte.
- `tests/integration/transfer/export.test.ts` e `import.test.ts`: round-trip v3
  con mapas v2, lectura de documentos y estilos v1, remapeo de IDs y avisos.
- `tests/unit/ipc-registry.test.ts` y `tests/unit/world-craft-api.test.ts`: los
  diez canales `maps:*` de #154 están en la allowlist y en el preload, con Zod y
  sin rutas (#155 los amplía a doce; ver §3.25).

**E2E (F7 ejecutado sobre el build real).** QA da **PASS** en la tercera pasada.
La **suite E2E completa queda en 103/103** y los **specs de mapas en 28/28**.

| Suite | Resultado | Cobertura |
|---|---|---|
| `tests/e2e/maps.spec.ts` | **7/7** | Lista, CRUD, papelera, búsqueda, panel de capas, 500 elementos, temas, miniatura, axe y layout 1024/1280/1600 |
| `tests/e2e/map-editor.spec.ts` | **15/15** | Dibujo, selección/movimiento/duplicado, vértices, deshacer/rehacer, capas, conflicto compacto, estados, `Intro`, layout, propiedades, paneles, barra de estado y lista a 1024×700 |
| `tests/e2e/map-editor-persistence.spec.ts` | **1/1** | Documento y revisión tras cerrar y relanzar sobre el mismo `userDataDir` |
| `tests/e2e/map-editor-export.spec.ts` | **3/3** | GeoJSON/SVG/PNG, importación directa con catálogo de errores y cancelación del diálogo nativo |
| `tests/e2e/map-editor-perf.spec.ts` | **1/1** | 500 elementos: carga, paneo y long tasks |
| `tests/e2e/assets-quarantine.spec.ts` | **1/1** | Sin regresión en la cuarentena de assets |
| `tests/e2e/assets-quarantine.spec.ts` | **1/1** | Sin regresión en la cuarentena de assets |

**Cierre del fixture.** `tests/e2e/fixtures/electron-app.ts` cierra Electron con
`app.exit(0)` dentro de `electronApp.evaluate` antes de `application.close()`.
El editor instala `beforeunload` cuando hay cambios pendientes y Playwright no
puede responder a ese aviso, así que un `close()` normal se quedaría esperando.
Es una medida **solo para pruebas** y el `userData` es temporal: el producto
sigue mostrando su diálogo de descarte y no se cambia el comportamiento real.

**Rendimiento (500 elementos, 3 pasadas en caliente).** Umbrales: carga
**≤ 1,5 s**, paneo p95 **≤ 33 ms** y **cero long tasks**. Medición final: carga
**399 / 415 / 493 ms** (mediana **415 ms**); paneo p95 **16,9 ms**; cero long
tasks en las tres pasadas. Entorno: Windows, Electron 45.3.4, 10 núcleos y
`deviceMemory` 16. La evidencia está en `test-results/qa-154/perf.json`; las
capturas de temas, estados y layout están en `test-results/qa-154/` (carpeta
**gitignored**).

**Metodología de la carga (nota de L5).** La carga de las tres pasadas se mide
**en caliente**: el chunk diferido de MapLibre/Terra Draw ya se descargó al
abrir el mapa por primera vez, así que esa cifra **no incluye el arranque en
frío del chunk**. El arnés mide además, como evidencia separada y sin volver a
sembrar el documento, la primera apertura tras `page.reload()`:
`coldStart.reloadOpenMs` es **968 ms** (rango observado **968–991 ms**), también
por debajo del umbral de 1.500 ms. Ese dato es informativo: el umbral se
mantiene sobre la mediana de las tres pasadas y **no se rebaja**.

**Ventana, temas, accesibilidad y offline.** El E2E recorre 1024, 1280 y 1600 px
sin scroll horizontal de página y comprueba Claro/Oscuro, foco visible,
navegación por teclado, `prefers-reduced-motion` y axe sin errores críticos en la
lista y el editor. **A 1280×800 se ven al menos 3 filas** de capas; **a 1024×700,
al menos 1 fila completa** con el estado por defecto, con la nota de capas en
tres líneas y sin truncar. Propiedades ocupa como máximo el **32 %** del panel y
Capas reserva al menos **12 rem**. A 1024×700 con
capa activa oculta o bloqueada, la barra de estado y la ayuda **no se solapan**;
la página puede ganar scroll vertical, nunca horizontal. Con el banner de
conflicto, el banner mide **≤ 64 px** (medido **58,7 px**) y el **alto** del
lienzo se queda en el mínimo duro de **288 px** (18 rem); sin banner sube a unos
**346 px**. El **ancho** de la columna a 1024 es de **480 px** (≈474 px
dibujables). La excepción de alto está aceptada en el contrato §2.3.
**Residual LOW aceptado por QA (conflicto + capa activa bloqueada):** a 1024×700
la lista queda en unos **93 px** frente a una fila de ~**106 px**; no hay solape
ni scroll horizontal y el panel sigue desplazándose. No hay contenido inaccesible.
MapLibre carga su worker local y no hay teselas, glifos, sprites ni estilos
remotos. Las exportaciones e importaciones usan el diálogo nativo del proceso
principal y no devuelven rutas al renderer.

**Preservación de datos.** El E2E guarda y vuelve a abrir un mapa; además,
`map-editor-persistence.spec.ts` **1/1** cierra la aplicación y la relanza sobre
el mismo `userDataDir` para comprobar que el documento y la revisión sobreviven.
El conflicto no sobrescribe. La lectura v1→v2 no reescribe la fila hasta
guardar; duplicar y transferir conservan el documento. Un documento v3+ cae en
`invalid` sin vista de consulta y **no se modifica**. Un build anterior a
#154 no muestra mapas v2, pero no los borra ni los convierte. **QA: PASS** en la
tercera pasada y **seguridad: PASS con 0 HIGH** en el re-chequeo.

**Estado de seguridad.** `security-champion` da **PASS con 0 HIGH**. El MEDIUM
de lectura acotada de importación queda cerrado (`O_NOFOLLOW` cuando existe,
`fstat` sobre el handle, lectura máxima `maxBytes + 1` y cierre en `finally`), y
los dos LOW (cabecera PNG con IHDR/dimensiones y nombre importado sin Cf/Cc)
están corregidos. Residuales **LOW aceptados**: `O_NOFOLLOW` ausente en Windows
(mitigado con `lstat` + `fstat`), FIFO POSIX teórico, fallbacks de texto en main
y tope PNG de 16384 a revisar si #155 sube el ancho. Verificación final:
`pnpm typecheck`, `pnpm lint`, `pnpm test:unit` 1004 (5 skipped),
`pnpm test:components` 359, `pnpm test:integration` 288 (1 skipped),
`pnpm build` y `pnpm verify:build` en verde. Solo queda la **publicación local**.

### 3.25 Mapas M2-02c: etiquetas, herramientas y exportación cartográfica (implementado, #155)

**Alcance.** Documento y estilo v3 con lectura v1/v2; etiquetas; snap y
alineación; multiselección; medida, escala y leyenda; fondo raster local; teclado
AA; política `Multi*`/agujeros/`GeometryCollection`; exportación a encuadre actual
o extensión completa; y garantía de 2.000 elementos medida. **No cubre** los
marcadores mapa-ficha ni `map_entity_links` (#82), la edición de agujeros ni el
dibujo de líneas y polígonos por teclado (límites declarados). **QA: PASS**
(segunda pasada) y **seguridad: PASS con 0 HIGH**.

**Unitarias (`tests/unit/maps/`).** `document-v3`, `style-v3`, `document-v2` y
`style-v2`: lectura v1/v2→v3, escritura solo v3, `label` y `background`, límites
de 500 etiquetas, rechazo de v4+ y estado `invalid`. `geojson-multi`,
`geojson` e `import-feedback`: aplanado de `Multi*` con aviso, agujeros
conservados, `GeometryCollection` con código propio y mensajes de importación.
`editor-labels`, `editor-measure`, `editor-scale-bar`, `editor-legend`,
`editor-snap`, `editor-alignment`, `editor-multiselect`, `editor-keyboard-edit`,
`editor-extent`, `raster`, `editor-background` y `background`: anclas y escape,
unidades y área, pasos 1-2-5, prioridad de snap, marquesina y bbox, nudge y
coordenadas, viewport de extensión, canvas acotado y validación del fondo.
`contracts`, `handlers`, `remap` y `world-craft-api`: 12 canales `maps:*`,
guardas y remapeo de etiquetas y fondo. `svg-export` y `editor-export-plan`:
composición determinista con etiquetas, escala, leyenda y raster, y aviso
`backgroundOmitted` por encima de 1,5 MiB.

**Componentes (`tests/components/`).** `map-label-controls`,
`map-background-dialog`, `map-export-dialog`, `map-feature-list`,
`map-editor-properties` y `map-editor-view`: etiqueta, color y halo, estados del
fondo (`none`/`loading`/`ready`/`missing`/`error`), opciones de exportación,
lista de elementos con ventana de 20 y `aria-activedescendant`, coordenadas
editables y nudge, con axe en ambos temas.

**Integración.** `tests/integration/maps/service.test.ts` guarda y relee v3;
`tests/integration/transfer/export.test.ts`, `import.test.ts` y
`background.test.ts` cubren el round-trip v3 con etiquetas y fondo, el remapeo
del `assetId`, el rechazo si falta el asset y la lectura de paquetes v1/v2;
`tests/integration/trash/asset-references.test.ts` comprueba
`json_extract` sobre `maps.style` y que un asset referenciado no se borra;
`tests/integration/assets/service.test.ts` cubre el flujo de importación del
fondo. `0010_maps` y `user_version` 11 siguen intactas.

**E2E (build real).**

| Suite | Resultado | Cobertura |
|---|---|---|
| `map-editor.spec.ts` | **verde** | Editor base de #154 sin regresión, detalles y layout |
| `map-editor-labels.spec.ts` | **2/2** | Crear, editar, ocultar y exportar etiquetas; color AA; detalles a 1024/1280/1600 |
| `map-editor-tools.spec.ts` | **verde** | Snap, alineación, medida, escala y leyenda |
| `map-editor-background.spec.ts` | **3/3** | Importar fondo, estado `ready`, asset ausente y exportación |
| `map-editor-keyboard.spec.ts` | **verde** | Lista, nudge, coordenadas y añadir punto con `Intro` |
| `map-editor-multi-holes.spec.ts` | **verde** | Aplanado de `Multi*`, agujeros y `GeometryCollection` |
| `map-editor-export-extent.spec.ts` | **verde** | Encuadre actual vs extensión completa en SVG y PNG con raster |
| `map-editor-perf-2000.spec.ts` | **verde** | 2.000 elementos (500 etiquetas y 1 raster) |
| Suite completa | **131/133** | Dos flakes externos: `visual-audit.spec.ts:785` (pasó al repetir) y `worlds.spec.ts:563` (reproducido en `origin/dev`) |

**Rendimiento de 2.000.** Tres pasadas en caliente con 2.000 features, 500
etiquetas y un raster: carga **310–356 ms**, p95 de frame **16,8–16,9 ms**, fps
efectivos **60,2–60,6** y **0 long tasks**. El p95 absoluto supera 16,67 ms en
~0,23 ms por la cuantización de `requestAnimationFrame`; se acepta y la garantía
se mantiene en **2.000** (2.000 es también el límite de importación). El
**arranque en frío de 2.000 no se midió**: `page.reload()` resultó inestable y
no forma parte de la garantía. Evidencia en
`test-results/qa-155/perf-2000.json` (carpeta gitignored).

**Ventana, temas, accesibilidad y offline.** Ventana comprobada a 1024, 1280 y
1600 px sin scroll horizontal de página; Capas reserva 8,5 rem en ventanas
estrechas y 16,5 rem desde 1121 px, y Propiedades ocupa 50/55/60 % con lista y
detalles con scroll propio. Etiquetas y halo se verifican en Claro y Oscuro con
`design-tokens.test.ts` (63/63, `ochre` 4,83:1 en Claro y 8,24:1 en Oscuro), y
axe pasa en el editor con selección. El teclado cubre lista, nudge, coordenadas y
añadir punto; las líneas y los polígonos se dibujan con ratón y así se declara.
`prefers-reduced-motion` se respeta. Offline: sin teselas, glifos, sprites ni
fuentes remotas; el fondo es un asset local por IPC.

**Preservación y residuales.** Etiquetas, agujeros y fondo sobreviven a guardar,
reabrir y transferir; un asset ausente degrada a mapa sin fondo sin perder el
resto y no se borra un asset referenciado. **Residuales aceptados:** el diálogo de
fondo aplica al momento y «Cerrar» no revierte (claves `background.apply/cancel/
pending` sin uso y un `removeDialog.body` que promete `Ctrl+Z`; limpieza
posterior), la miniatura no incluye etiquetas/escala/leyenda/raster, el snap no se
aplica al arrastrar la forma completa, las guías no siempre son visibles, el
arranque en frío de 2.000 no se mide y `data-export-warnings` no se implementó.
Los flakes de `visual-audit` y `worlds` se tratan en una issue aparte.

**Recuentos finales.** `pnpm test` ejecuta **1.198 unitarias**, **424 de
componentes** y **299 de integración** (1 omitida) en **162 archivos**; `pnpm
build`, `pnpm typecheck` y `pnpm lint` están en verde. La suite E2E completa queda
en **131/133** por los dos flakes externos indicados; no queda ningún fallo de
#155.

### 3.26 Mapas: pantalla completa del editor (implementado, #163)

**Alcance.** Botón y `F11` para que el editor ocupe la ventana, salida con `Esc`
o el botón, foco al lienzo al entrar y de vuelta al control al salir, `inert` en
rail, barra superior y enlace de salto, aviso visible si se usa el respaldo de
ventana y estado pendiente con spinner. Sin datos, documento, IPC ni exportación.

**Componentes.** `tests/components/map-editor-view.test.tsx` añade 6 casos:
API ausente, rechazo, promesa pendiente con timeout de 300 ms, API nativa,
coordinación con menú/diálogo/F11 y botón deshabilitado durante la carga;
comprueba `inert` y su restauración al salir y al desmontar.

**E2E.** `tests/e2e/map-editor-fullscreen.spec.ts` comprueba menú de aplicación
nulo, ventana del sistema no fullscreen tras F11, pendiente y timeout, aviso
visible, `inert` y límites de Tab/Shift+Tab, `scrollWidth`, paneles cerrados a
1024, 1280 y 1600 px, Claro/Oscuro y axe.

**Evidencia.** Typecheck, lint, 1.198 unitarias, 430 de componente, 299 de
integración (1 omitida) y build en verde; E2E de fullscreen 1/1, teclado 6/6 y
editor 16/16. **QA: PASS** y **seguridad: PASS con 0 HIGH**.

**Residuales.** La transición nativa real no se observa en este Electron (la
promesa queda pendiente y cae al respaldo); Esc en fullscreen nativo con un menú
abierto lo gestiona Chromium; el encuadre/zoom no se compara en E2E; los toasts
globales quedan fuera del elemento fullscreen nativo. El menú nulo retira
`Ctrl+R` y `Ctrl+Shift+I` en desarrollo; el flujo es `pnpm dev`.

### 3.27 Mapas: modos de medida Distancia y Área (implementado, #162)

**Alcance.** Selector de modo **Distancia / Área** en la herramienta Medir del
editor vectorial (#155). Modo de sesión `distance` por defecto en cada
activación; cambiar de modo conserva los puntos; la distancia acumula con dos o
más puntos y **nunca cierra ni rellena**; el área exige tres, no mezcla la
lectura de distancia y añade el **perímetro** al terminar. `Intro` con guardas
por modo, `Esc` borra sin salir de Medir, selector `radiogroup` accesible en la
barra de estado y anuncios con la única región viva. Sin documento, historial,
base de datos, exportación, IPC ni dependencias.

**Unitarias.** `editor-measure`: `measurePerimeterMeters` (triángulo conocido,
menos de tres puntos y coordenadas no finitas) y cálculo de longitud/área por
modo. `editor-style`: en `distance` una polilínea de tres o más puntos no cierra
ni rellena; en `area` el anillo se cierra y rellena desde el tercero.

**Componentes.** `map-editor-view` (78 casos entre los dos archivos del editor):
selector visible solo con Medir activo, `role=radiogroup`/`radio` y
`aria-checked`, tabindex móvil, flechas/Inicio/Fin/Espacio, clic en la opción ya
marcada sin efecto, cambio de modo conservando puntos, lectura vacía/en
curso/terminada por modo, perímetro y `data-measure-mode`. `map-editor-page` sin
regresión.

**E2E.** `map-editor-tools.spec.ts` (4/4): `M` activa Distancia, dos puntos dan
distancia, el tercero sigue en distancia sin área, cambio a Área por teclado
conservando puntos, área sin distancia contradictoria, `Intro` anuncia área y
perímetro, `Esc` limpia sin salir de Medir, matriz 1024/1280/1600, Claro/Oscuro,
axe, foco visible al tabular desde el conmutador y peor caso (área terminada con
perímetro) a 1024×700 y 1280×800 con `scrollWidth`, sin solapamiento por
`boundingBox`. `map-editor.spec.ts` (1/1): tras una recarga por conflicto con
Medir activo el selector sigue visible.

**Evidencia.** Typecheck, lint y build en verde; `pnpm test:unit` 1.203 (5
omitidas), componentes 436, E2E focalizados de medición 4/4 y conflicto 1/1. La
suite E2E completa se ejecuta una vez por lote antes de fusionar en `dev`.

**Residuales.** Ninguno bloqueante. El anillo `:focus-visible` no se comprueba en
E2E porque Chromium no lo expone de forma estable; se verifica el foco con
`toHaveFocus()`. Con aviso de capa, Medir activo y guardado sucio a 1024×700 la
página puede ganar scroll vertical (permitido); nunca horizontal.

### 3.28 Mapas: editor raster v4 con capas, escala, medida y autoguardado (implementado, #190 y #191)

**Alcance.** Shell del editor raster (#190) y su rebanada 172B (#191): panel de
las seis capas canónicas con visibilidad, bloqueo, opacidad (0–100 %) y orden Z
recuperable; escala del lienzo en metros por píxel; medida efímera de distancia
y área en unidades del mapa; autoguardado del documento v4 (debounce 1,2 s),
guardado explícito con `Ctrl+S`, estados, conflicto de revisión sin sobrescribir,
recarga, «Guardar como copia» y salida con Guardar/Descartar/Quedarse. Sin
pintura, sellos, conversión v3→v4 ni migración SQL.

**Unitarias.** `raster-layers`: orden (subir/bajar y extremos), visibilidad,
bloqueo, opacidad normalizada a tres decimales y acotada, y escala normalizada a
seis decimales con rechazo de valores no finitos o ≤ 0. `raster-measure`:
distancia por polilínea, conversión px→m con la escala, área por shoelace,
conversión px²→m² y formato en m/km/m²/ha/km². `document-v4` y `contracts`
cubren la permutación de las seis IDs, el rechazo de duplicados y omisiones y la
compatibilidad de los documentos existentes.

**Componentes.** `map-editor-raster-edit`: panel de capas, escala, guardado y
conflictos, medida (ratón y teclado) y página con salida y conflicto.
`use-raster-editor`: autoguardado, guardado explícito, conflicto/copia y salida.
`map-editor-raster`: estados, controles de cámara y pantalla completa sin
regresión.

**E2E.** `map-editor-raster.spec.ts` (2/2): creación v4, apertura, vacío, cámara,
rejilla, pantalla completa y matriz 1024/1280/1600, Claro/Oscuro, axe y
`prefers-reduced-motion`. `map-editor-raster-layers.spec.ts` (2/2): ocultar,
bloquear, cambiar opacidad y reordenar; escala a 2 m/px; distancia y área;
guardado, reapertura y salida con cambios; y la matriz de ventana y temas del
panel de capas con axe y `reduced-motion`. Sin scroll horizontal; un nombre de
120 caracteres o el banner de conflicto pueden añadir scroll vertical de página.

**Evidencia.** `pnpm typecheck`, `lint`, `test:unit`, `test:components`,
`test:integration` y `build` en verde; E2E raster 4/4. La suite E2E completa se
ejecuta una vez por lote antes de fusionar en `dev`.

**Residuales.** La pintura, los sellos y la conversión v3→v4 siguen pendientes:
el contenido de un mapa v4 importado se conserva pero no se dibuja.

## 4. Cobertura

No se persigue un porcentaje global como meta. Se exige cobertura alta en:

- Migraciones y backups: **100 % de los caminos críticos**.
- Importación/exportación: casos válidos, inválidos y límites.
- IPC: todos los canales.
- Dominio: reglas de integridad.

La cobertura se mide con Vitest y se revisa en cada PR que toque esas áreas. Un
descenso injustificado bloquea la puerta de QA.

## 5. Datos de prueba

- Fixtures pequeños y legibles; sin datos personales reales.
- Nombres ficticios y evidentes (`Mundo de ejemplo`, `Personaje #1`).
- Imágenes de prueba generadas o de dominio público.
- Bases temporales en el directorio de pruebas; nunca la base del usuario.
- Los E2E crean un `userData` temporal en `os.tmpdir()`, comprueban que la
  aplicación lo usa de verdad y lo borran al terminar.

## 6. CI

| Job | Bloqueante | Qué ejecuta |
|---|---|---|
| `lint` | Sí | ESLint + `format:check`. |
| `typecheck` | Sí | `tsc --noEmit` por proyecto (`tsconfig.node`, `tsconfig.web` y `tsconfig.tests`). |
| `test` | Sí | `pnpm test`: **1004 unitarias** (5 omitidas), **359 de componentes** y **288 de integración** (1 omitida) con la verificación final de #154. La primera integración en paralelo agotó el tiempo de un test pesado de 8 MiB; la ejecución aislada pasó 288/288. |
| `build` | Sí desde #69 | `pnpm db:check`, `pnpm build` y `pnpm verify:build`: journal, artefactos, CSP, URLs remotas y externalización. |
| `package` | No, hasta M5 | `windows-latest`: `verify:native`, `dist`, `verify:build`, `package:checksums` y `verify:package --installer`; sin publicar ni subir artefactos. |
| `e2e` | No en CI | Sin job de PR: el spec afectado se ejecuta en local antes de `review`; la suite completa, una vez por lote antes de fusionar en `dev` (ADR 0037), y en el workflow de release de M5, en Windows. |
| `gitleaks` | No | Escaneo de secretos. |
| `audit` | No | `pnpm audit --audit-level=high`; #165 fija `cross-spawn@7.1.2` en `pnpm-workspace.yaml` para cerrar GHSA-ghv9-86vm-4v8m sin afectar al runtime. |

Desde #69, `lint`, `typecheck`, `test` y `build` son required en los rulesets
`protect-dev` y `protect-main`; el job `build` incluye `db:check`. `package`
sigue sin ser required: empaquetar NSIS en Windows es lento y la build de release
completa llega con M5. Desde #70, `test` incluye las pruebas de componentes y no
hay job `e2e` en las PRs: los E2E se ejecutan en local antes de `review` y en el
workflow de release de M5 porque abren la aplicación real en Windows. La matriz
visual de M1.5 se ejecuta en local con `pnpm test:audit` (#133) y tampoco va en
CI por PR; la auditoría final de accesibilidad y la revisión manual siguen en
#93.
`verify:native` se ejecuta en el job `package` de Windows desde #68. La CI no
tiene credenciales ni datos de usuario; el job `package` no recibe `GH_TOKEN`.
`gitleaks` y `audit` se revisan en la puerta de seguridad y no bloquean una PR
que no toca secretos ni dependencias.

### 6.1 Caché, límites gratuitos y build de Windows en M5

- **Caché.** `.github/actions/setup` usa `actions/setup-node` con `cache: pnpm`
  y la clave derivada de `pnpm-lock.yaml`; la instalación siempre usa
  `pnpm install --frozen-lockfile`. No hay caché manual ni se cachean `out/`,
  `release/` ni bases de datos. Un cambio de lockfile invalida la caché.
- **Límites.** El repositorio es público y usa GitHub Free: los runners estándar
  de Ubuntu y Windows no consumen minutos facturables. Los límites operativos
  que hay que vigilar son el tiempo máximo por job (6 h), los jobs concurrentes
  del plan y el almacenamiento de caché (10 GB por repositorio, con expulsión de
  entradas no usadas). `concurrency` cancela ejecuciones antiguas de la misma
  rama y ningún job sube artefactos, salvo la release de M5. Si GitHub cambia
  estas condiciones, se revisa el [ADR 0013](../adr/0013-ci-releases.md).
- **Build de Windows en M5.** El job `package` actual es la base: reutiliza
  `verify:native`, `dist`, `verify:build`, `package:checksums` y
  `verify:package --installer`. En M5 se añadirá un workflow de release que se
  dispare con un tag `vX.Y.Z` desde `main`, ejecute esos mismos pasos en
  `windows-latest`, publique el instalador NSIS, `latest.yml` y `SHA256SUMS` en
  GitHub Releases y pruebe la actualización real. La publicación usará solo el
  `GITHUB_TOKEN` del repositorio; no se añaden secretos de Supabase, Vercel ni
  R2. Cuando el tiempo del job sea aceptable, `package` podrá pasar a required;
  la firma de código sigue siendo opcional (ADR 0015).

## 7. Checklist de QA por issue

- [ ] Criterios de aceptación cumplidos.
- [ ] Tests nuevos o actualizados y en verde.
- [ ] Typecheck, lint, `pnpm test`, `pnpm db:check`, build y `verify:build` en
      verde; `verify:native` si se toca el módulo nativo; `verify:package` y
      `verify-install.ps1` si se toca el empaquetado o el actualizador.
- [ ] Ventana a 1024, 1280 y 1600 px.
- [ ] Temas Claro y Oscuro, contraste AA.
- [ ] Teclado, foco, axe y movimiento reducido.
- [ ] Preservación de datos si hay migración o borrado.
- [ ] Offline si toca arranque, datos o actualizaciones.
- [ ] Seguridad Electron si toca IPC, assets, importación o CSP.
- [ ] Manual actualizado si el cambio es visible.
- [ ] Task file actualizado.

## 8. Checklist de release

- [ ] CI en verde en `dev`, incluido el job `package` de Windows.
- [ ] `pnpm verify:native`, `pnpm dist`, `pnpm package:checksums` y
      `pnpm verify:package --installer` en verde.
- [ ] Instalador generado y probado en una máquina limpia con
      `scripts/verify-install.ps1 -AcceptInstallTest`.
- [ ] Actualización desde la versión anterior probada en local y, en M5, contra
      GitHub Releases.
- [ ] Desinstalación conserva `userData` y muestra el aviso.
- [ ] Copia y restauración probadas.
- [ ] Versión coherente entre `package.json`, `APP_VERSION`, `latest.yml` y
      `ProductVersion`.
- [ ] Licencias y `THIRD-PARTY-NOTICES.md` incluidos en el instalador.
- [ ] Manual actualizado.
- [ ] Changelog actualizado.
- [ ] SHA-256 y `SHA256SUMS` publicados; `latest.yml` con SHA-512 correcto.
- [ ] SmartScreen documentado; se comprueba que el instalador sigue sin firma
      salvo que se haya aprobado lo contrario (ADR 0015).
- [ ] Release etiquetada en GitHub Releases (M5) y `latest.yml` correcto.
- [ ] Confirmado que el job `package` no recibe credenciales ni sube artefactos.

## 9. Cuándo se ejecuta cada nivel

| Momento | Unit | Integración | E2E | Manual |
|---|---|---|---|---|
| Cada cambio | Sí | Si toca datos | No | No |
| Antes de `review` | Sí | Sí | Flujo afectado | Si es visual |
| Antes de publicar | Sí | Sí | Sí | Si hay UI |
| Antes de un release | Sí | Sí | Sí | Completo |

La matriz visual (`pnpm test:audit`) se ejecuta antes de `review` cuando la tarea
toca pantallas, estilos o textos visibles, y antes de una release.

## 10. Documentos relacionados

- [Arquitectura](../arquitectura.md)
- [Persistencia](../persistencia.md)
- [Continuidad](../continuidad.md)
- [Sistema de diseño](../diseno/sistema-de-diseno.md)
- [ADR 0010](../adr/0010-testing-strategy.md)
- [ADR 0013](../adr/0013-ci-releases.md)
- [ADR 0016](../adr/0016-sqlite-migrations-safe-mode.md)
- [ADR 0017](../adr/0017-assets-service-sharp-orphan-purge.md)
- [ADR 0018](../adr/0018-nsis-packaging-and-update-service.md)
- [ADR 0028](../adr/0028-trash-versions-and-pre-purge-backup.md)
- [ADR 0032](../adr/0032-assets-world-fk-quarantine.md)
