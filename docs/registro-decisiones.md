# Registro de decisiones de World Craft

Registro append-only de las decisiones de producto y arquitectura tomadas
durante la planificación y el desarrollo. Cada entrada indica la fecha, el
contexto, la decisión, sus consecuencias y las issues afectadas. Las decisiones
arquitectónicas se reflejan también en `docs/adr/`; este registro conserva el
histórico de la conversación y del plan.

> **Nota de alcance.** Las entradas anteriores al 18/11/2026 correspondían a la
> etapa web (Next.js, Supabase, Vercel y Cloudflare R2) y se conservan en el
> historial de git. Este registro se reinicia con el pivote a escritorio: las
> decisiones vigentes son las de esta página y las de los ADRs 0001–0038.

## 2026-11-18 — Pivote a aplicación de escritorio Windows

**Contexto.** La etapa web llegó a M0: shell, sistema de diseño, i18n, esquema
PostgreSQL con RLS y almacenamiento R2. No había producto ni datos reales de
usuarios. El usuario decidió convertir World Craft en una **aplicación de
escritorio Windows instalable**, con persistencia local y sin dependencia de
servicios cloud. El objetivo es coste 0 €/mes, privacidad, funcionamiento
offline y control total de los datos.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-020 | Shell de escritorio | **Electron + Vite + React 19 + TypeScript**. Se descartan Tauri 2, .NET/WPF y Avalonia por el ecosistema React que necesitan Tiptap, React Flow, MapLibre y shadcn/ui. | Instalador más grande (~100 MB) a cambio de madurez, SQLite nativo y actualizaciones. ADR 0001. |
| D-021 | Persistencia | **SQLite + better-sqlite3 + Drizzle ORM + Zod**, con FTS5 para búsqueda y migraciones versionadas. Se descartan `node:sqlite`, libSQL, JSON/lowdb, IndexedDB y PGlite. | Base de datos de un solo archivo, transaccional y portable; operaciones en el proceso principal. ADR 0002. |
| D-022 | Archivos | Assets en el sistema de archivos local, bajo `userData`, con rutas relativas y protocolo propio `wc-asset://` validado. Se descarta `file://`. | El renderer no ve rutas absolutas; las imágenes se re-codifican a WebP con miniaturas. ADR 0005. |
| D-023 | Instalador y actualizaciones | **electron-builder + NSIS por usuario** en `%LOCALAPPDATA%\Programs\World Craft`, sin admin, y **electron-updater** con GitHub Releases. | Actualizar o desinstalar nunca toca `userData`; actualización opcional y cancelable. ADR 0003. |
| D-024 | Seguridad Electron | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, CSP estricta, IPC allowlisted con Zod y sin contenido remoto. | El renderer no accede a Node; cada canal tiene contrato tipado. ADR 0004. |
| D-025 | Modelo de usuario | **Aplicación local de un solo usuario**: sin auth, allowlist, invitaciones, roles por mundo ni RLS. | Desaparecen las tablas y flujos de acceso; la seguridad se centra en el aislamiento del renderer y las rutas. ADR 0011. |
| D-026 | Temas y diseño | **Dos temas, Claro y Oscuro**, con tokens en tres capas, contraste AA y diseño para ratón/teclado. Ventana mínima **1024×700**; referencias 1024, 1280 y 1600. | Sin requisitos móviles ni responsive web; se conserva la estética de «taller de cartógrafo». ADR 0006. Revisada estéticamente por D-048/ADR 0025 (2026-11-21). |
| D-027 | Editor | **Tiptap 3** sobre ProseMirror, con extensiones propias y contenido JSON + texto plano. Las extensiones Pro no se contratan. | Historial por snapshots propios; colaboración fuera del MVP. ADR 0007. |
| D-028 | Mapas y grafo | **MapLibre GL JS + Terra Draw** con GeoJSON, y **React Flow 12 + ELK.js** para el grafo. | Spike temprano para mapas y exportación SVG; layout en worker y filtros para grafos grandes. ADR 0008. |
| D-029 | Idioma | Español en el MVP, con catálogo tipado y estructura preparada para inglés e italiano; `Intl` para fechas y números. | Sin cadenas visibles dispersas; identificadores en inglés. ADR 0009. |
| D-030 | Pruebas | **Vitest** para dominio, esquema, migraciones e IPC; **Testing Library** para componentes; **Playwright Electron** para E2E; **axe-core**, gitleaks y auditoría de dependencias. | Cada migración y el instalador incluyen prueba de preservación de datos. ADR 0010. |
| D-031 | Copias y recuperación | Copia diaria rotativa, copia previa a cada migración, `PRAGMA integrity_check`, restauración guiada y exportación de mundo en ZIP. | Los datos siempre tienen una copia recuperable; la app arranca en modo seguro si la migración falla. ADR 0012. |
| D-032 | CI y releases | CI en GitHub Actions con `lint`, `typecheck` y `test` como required checks; `gitleaks` y `audit` no bloqueantes; `build` se añade con el scaffold de Electron; releases NSIS en GitHub Releases. | Repo público con Actions gratuitas; sin servicios de pago. ADR 0013. |
| D-033 | Estructura y tooling | Aplicación única, no monorepo, con `src/main`, `src/preload`, `src/renderer` y `src/shared`; Node 22 LTS, pnpm y TypeScript estricto. | Baseline sin Next.js; el scaffold Electron se crea en M0. ADR 0014. |
| D-034 | Firma de código | La firma de Windows queda **opcional, de pago y fuera del MVP**; el instalador se distribuye sin firmar y se documenta SmartScreen. | Solo se adopta con aprobación explícita y ADR propio. ADR 0015. |
| D-035 | Modelo de agentes | Se eliminan `model:` y las variantes fijas del frontmatter de los ocho agentes. Los subagentes heredan el modelo y la variante de la sesión. | El usuario puede usar su suscripción de OpenCode o el modelo gratuito; no se fuerza proveedor. La variante sigue recomendada por issue. |
| D-036 | Catálogo de issues | Se sustituyen los hitos y el catálogo web por M0–M5 de escritorio y Backlog; se añaden `area: desktop`, `area: persistence` y `area: packaging`, y se elimina `area: auth`. | Las issues web se borran con autorización del usuario; los números no se reutilizan. |

### Issues y publicación

El pivote se trabaja en la rama local `docs/desktop-pivot`, con un commit
local y sin push ni PR hasta que el usuario lo pida. Las issues antiguas se
eliminan y el catálogo nuevo empieza en el número siguiente disponible. El
inventario completo de archivos, issues, labels, hitos y cuentas externas está
en [`docs/cambio-a-escritorio.md`](cambio-a-escritorio.md).

## 2026-11-18 — Cierre documental del pivote

**Contexto.** El pivote afecta a reglas, agentes, documentación, tooling y
catálogo de issues. Para que el repositorio no mezcle dos arquitecturas, se
sustituyen los documentos y ADRs web por la serie de escritorio.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-037 | Documentación | Reescribir `AGENTS.md`, plan, arquitectura, proceso, agentes, variantes, persistencia, esquema, migraciones, continuidad, manual, diseño, i18n y calidad; sustituir los ADRs 0001–0020 por 0001–0015. | Los documentos web quedan en el historial de git; no se mantienen en paralelo. |
| D-038 | Limpieza del repositorio | Eliminar el código y la configuración web, conservar un baseline mínimo de tooling (`src/shared/app-info.ts` y su test) y dejar el scaffold Electron para la primera issue de M0. | `lint`, `typecheck` y `test` siguen funcionando sin Next.js; `build` llega con el scaffold de Electron. |
| D-039 | Cuentas externas | El usuario cerrará manualmente Supabase, Vercel, Cloudflare R2, UptimeRobot y los secretos de GitHub Actions de la etapa web. Sentry y Resend no se configuraron; si se hubiera creado alguno, se cierra igualmente. | Se documenta el inventario y las comprobaciones en `docs/cambio-a-escritorio.md`. |

## 2026-11-18 — Persistencia local implementada (M0-04)

**Contexto.** La issue #64 convierte la decisión de persistencia del pivote en
infraestructura ejecutable: abrir SQLite en `userData`, comprobar integridad,
migrar con copia previa y arrancar en modo seguro si algo falla. Todavía no hay
instalador ni tablas de dominio; la restauración guiada y la interfaz de copias
pertenecen a M0-07.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-040 | SQLite, migraciones y modo seguro | `better-sqlite3` 13.2.0 con Node-API 10 y prebuild compartido, sin `electron-rebuild`; base en `userData/data/world-craft.sqlite` con WAL, `synchronous=NORMAL`, `foreign_keys=ON` y `busy_timeout=5000`; una conexión de main; integridad antes de WAL; runner propio sobre el journal de Drizzle con Zod, checksum SHA-256 normalizado, lote transaccional y `user_version` como número de migraciones aplicadas; copia online con manifiesto, SHA-256 e integridad antes de migrar una base existente; rechazo de bases con tablas propias sin `schema_migrations`; modo seguro sin conexión de escritura, códigos estables, log JSONL rotativo sin contenido y diálogo nativo con abrir copias, continuar o salir; `better-sqlite3` y `drizzle-orm` externalizados y `drizzle/` copiado al build. | La actualización no puede dejar una base a medias ni perder datos; un fallo se explica sin exponer SQL ni rutas; la restauración guiada, la retención de copias y la UI quedan para M0-07; #68 debe desempaquetar el módulo nativo del asar; el bloqueo de instancia única se cierra antes de M1/#68. ADR 0016. |

## 2026-11-19 — Copias y restauración implementadas (M0-07)

**Contexto.** La issue #67 implementa el alcance de D-031 y completa la deuda de
D-040 sin cambiar ninguna decisión.

- Copias automáticas diaria, semanal y mensual al arrancar, con buckets locales y
  retención 7/4/12; manifiesto v2 compatible con la lectura de v1; las copias
  solo contienen SQLite y manifiesto, no assets.
- Retención de 5 copias pre-migración, que cierra la deuda del ADR 0016;
  `pre-restore` no se poda y su recuperación es manual.
- Restauración desde el diálogo nativo de modo seguro con verificación,
  confirmación, copia pre-restauración en bruto, lock, marcador durable
  `.restore.pending`, `.rollback`, relanzamiento y detección de restauraciones
  interrumpidas. La pantalla Ajustes → Datos y las copias manuales siguen
  previstas para M1.
- Residuales documentados: sin `requestSingleInstanceLock` el lock no es una
  exclusión mutua estricta; un lock obsoleto o ilegible puede requerir borrado
  manual de `data/.restore.lock`; una base de 0 bytes se considera nueva; una
  base válida con restos obliga a modo seguro; la limpieza fallida de
  `.rollback` puede repetir el modo seguro; la rotación se difiere si no hay
  copia nueva ni pre-migración; hasta tres `integrity_check` por arranque; y la
  durabilidad cubre el cierre del proceso, no un corte de energía.
- Referencias: ADR 0012, ADR 0016, `docs/persistencia.md` y `docs/continuidad.md`.

## 2026-11-20 — Empaquetado, actualizaciones y preservación implementados (M0-08)

**Contexto.** La issue #68 materializa el ADR 0003 en un instalador Windows real
sin administrador y en una actualización manual que no puede perder datos. El
MVP sigue sin release pública ni firma de código, y la comprobación automática
con su interruptor pertenece a Ajustes (M1). La prueba real se hizo en local con
el instalador 0.1.0; la actualización contra GitHub Releases se completará en M5.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-041 | Empaquetado NSIS, actualizador manual y preservación | electron-builder 26.18.0 con configuración comentada en `electron-builder.config.cjs`, recursos en `resources/`, salida en `release/` ignorada y versión 0.1.0; NSIS asistido por usuario (`oneClick:false`, `perMachine:false`, `allowElevation:false`, `customInstallMode` al usuario actual, `%LOCALAPPDATA%\Programs\World Craft`, acceso directo solo en Inicio, sin página de componentes, `deleteAppDataOnUninstall:false` y aviso de datos conservados al desinstalar); paquete x64 con asar, `asarUnpack` de `better-sqlite3`, `sharp` y `@img`, `npmRebuild:false`, `supportedArchitectures` con `current`/`win32` y poda `afterPack` de binarios no x64; sin firma (`signExecutable:false`, `verifyUpdateCodeSignature:false`, `forceCodeSigning:false`) y `latest.yml` sin Ed25519 porque electron-builder 26.18.0 no la soporta; electron-updater 6.8.11 y builder-util-runtime 9.7.0 externalizados, sin auto-check, comprobación manual de 30 s con `epoch`, descarga con consentimiento y cancelación real por `CancellationToken`, instalación solo desde `downloaded` y reinicio consentido, `autoDownload:false` y `autoInstallOnAppQuit:false`; partición `electron-updater` con `cache:false`, allowlist HTTPS de GitHub, saneado de cabeceras y permisos denegados, sin envío de contenido y log `logs/updates.log` sin URLs ni rutas; instancia única antes de la base con `second-instance` enfocando la ventana; `resources/licenses/` con los 5 textos completos; job `package` no bloqueante en `windows-latest` con `verify:native`, `dist`, `verify:build`, `package:checksums` y `verify:package --installer`, sin publicar. | Actualizar, reinstalar y desinstalar no borran ni corrompen `userData`: la prueba real con actualización 0.1.0→0.1.1 conservó 194 archivos, incluida la base, los assets y las copias diarias; el instalador es de 132.698.671 bytes y no pide UAC ni escribe en HKLM; la actualización es opcional, cancelable y privada, pero no hay interruptor hasta Ajustes M1 porque tampoco hay auto-check; el instalador y `latest.yml` van sin firma y SmartScreen se documenta (ADR 0015); la actualización real contra GitHub Releases, la firma de manifiestos y el job `package` required quedan para M5/#69; el detalle está en el ADR 0018. |

- Referencias: ADR 0018, ADR 0003, ADR 0013, ADR 0015, ADR 0016,
  `docs/arquitectura.md`, `docs/continuidad.md` y `docs/persistencia.md`.

## 2026-11-20 — Mundos del MVP implementados (M1-01)

**Contexto.** La issue #72 abre el contenido de M1 con el primer CRUD completo.
El mundo es la raíz de fichas, mapas, manuscritos y partidas; había que fijar el
modelo, el borrado, la actividad, la portada, la descripción y el idioma sin
adelantar formatos ni funciones que dependen de issues posteriores. Las
decisiones de alcance se acordaron con el usuario y se crearon las issues de
seguimiento #114 (descripción enriquecida), #115 (portada) y #116 (integridad de
assets).

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-042 | Mundos del MVP | `worlds` como raíz con `slug` único global, borrado lógico (`deleted_at`), archivo (`status`/`archived_at`) e idioma `es`/`en`/`it`; `activity_log` por mundo con `diff` JSON; migración `0002_worlds` aditiva con `user_version` 3 y rollback; dominio puro en `src/main/worlds/` con transacciones que agrupan cada mutación y su actividad; ocho canales IPC con Zod estricto y guardas en el preload; dashboard, lista con búsqueda/filtro, página de mundo con progreso y actividad aislada; portada nullable a `assets` sin selector hasta #115; descripción en texto plano hasta #114; papelera visible y purga en #77; FK `assets.world_id` en #116. | El identificador de un mundo nunca se reutiliza; archivar es reversible y eliminar conserva la fila; la actividad global etiqueta cada acción con su mundo y excluye la papelera; el dashboard y la ficha caben a 1024 px en ambos temas; los datos existentes (`app_settings` y `assets`) se conservan al migrar; la portada y la descripción rica no bloquean el MVP. ADR 0019. |

- Referencias: ADR 0019, #114, #115, #116, #77, `docs/manual-de-usuario.md`,
  `docs/base-de-datos/esquema.md` y `docs/calidad/plan-de-pruebas.md`.

## 2026-11-20 — Tipos de entidad del sistema y campos personalizados (M1-02)

**Contexto.** La issue #73 necesita tipos con plantillas de campos distintas sin
migrar el esquema por cada campo. Había que decidir dónde viven los tipos del
sistema, cómo se protegen, cómo se validan las plantillas y los valores, cómo se
aíslan por mundo y cómo se transfieren con la exportación futura.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-043 | Tipos de entidad y campos personalizados | Los 18 tipos del sistema se siembran en la migración `0003_entity_types` como filas con `world_id NULL`, `is_system = 1` e IDs UUIDv7 fijos que coinciden con `src/shared/entity-types/catalog.ts`; los personalizados pertenecen a un mundo, usan claves únicas, iconos Lucide y tokens de color cerrados, y usan borrado lógico con `deleted_at`; la plantilla se guarda como JSON y se valida con Zod (texto, número, fecha, selección y referencia), y `validateEntityFieldValues` devuelve errores por `fieldKey`; los tipos del sistema no se editan ni se borran y se pueden duplicar en un mundo; duplicar un mundo copia sus tipos en la misma transacción; el formato `entity-types.v1` exporta e importa solo los tipos personalizados, sin IDs internos, y #78 lo compondrá en el ZIP del mundo. | Añadir campos no exige migrar el esquema; una importación no arrastra IDs ni datos de otro mundo; el catálogo y el seed se comparan en una prueba; el color nunca es el único indicador y usa la paleta verificada en ambos temas; la gestión visual de tipos y las fichas llegan con #74; la papelera visible de tipos y la purga, con #77. ADR 0020. |

- Referencias: ADR 0020, #74, #77, #78, `docs/base-de-datos/esquema.md`,
  `docs/base-de-datos/migraciones.md` y `docs/calidad/plan-de-pruebas.md`.

## 2026-11-20 — Fichas, galería, etiquetas y editor enriquecido (M1-03)

**Contexto.** La issue #74 convierte los tipos de #73 en la pantalla central de
la enciclopedia. Había que decidir el modelo de ficha y galería, el formato de
la descripción rica, cómo exponer las imágenes sin rutas, cómo filtrar etiquetas
y favoritos por mundo, cómo autoguardar sin perder contenido y cómo gestionar
los tipos personalizados desde la interfaz.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-044 | Fichas, galería, etiquetas y editor | Migración `0004_entities` aditiva con `entities`, `tags`, `entity_tags` y `entity_gallery`; ficha con tipo estable, slug único por mundo y borrado lógico; descripción como JSON de ProseMirror con lista cerrada de nodos y `description_text` para búsqueda, sin HTML; Tiptap 3 MIT (ADR 0007) limitado a formato básico y enlaces internos `wc-entity://<uuid>`; galería relacional ordenada y imagen principal por `assets`; `assets:list` y `assets:import` con diálogo nativo, WebP y miniaturas `wc-asset://thumb`; etiquetas de color por mundo con creación idempotente; filtros por tipo, etiqueta, favorito, estado y búsqueda en el proceso principal; autoguardado con debounce de 700 ms y guardado explícito; gestión visual de tipos personalizados con bloqueo del borrado y de la retirada o cambio de tipo de un campo si tienen fichas; creación rápida desde el shell. | La ficha completa se guarda y se recupera sin red; las imágenes no duplican archivos ni exponen rutas; el color no es el único indicador; los tipos del sistema solo se duplican; el tipo de una ficha no cambia tras crearla; la papelera y la restauración llegan con #77 y la búsqueda global con #76; la galería añade una tabla no prevista en el esquema objetivo, documentada con rollback. ADR 0021. |

- Referencias: ADR 0021, ADR 0007, ADR 0017, ADR 0020, #76, #77, #78,
  `docs/manual-de-usuario.md`, `docs/base-de-datos/esquema.md` y
  `docs/calidad/plan-de-pruebas.md`.

## 2026-11-20 — Relaciones tipadas y backlinks (M1-04)

**Contexto.** La issue #75 necesita unir las fichas de #74 con relaciones
tipadas, navegables y preparadas para el grafo de M2. Había que decidir cómo
representar la dirección y la etiqueta inversa, dónde viven los tipos del
sistema, cómo validar duplicados y aislamiento, qué borrar al eliminar una
arista y cómo exponer el grafo sin acoplar la ficha a su detalle.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-045 | Relaciones tipadas, etiquetas inversas y API del grafo | Migración `0005_relations` aditiva con `relation_types` y `relations`; 18 tipos del sistema sembrados con `world_id NULL`, `is_system = 1` e IDs UUIDv7 fijos que coinciden con `src/shared/relations/catalog.ts`; tipos personalizados por mundo con clave única y color de la paleta cerrada; aristas dirigidas con origen, destino, tipo, etiquetas opcionales, notas, fuerza 1–5 y metadatos JSON; la etiqueta efectiva es el override o el nombre del tipo y la inversa se lee desde la ficha de destino; se rechazan autorreferencias, duplicados exactos, duplicados invertidos de tipos simétricos, fichas o tipos de otro mundo y fichas en la papelera; los tipos del sistema no se editan ni se borran y los personalizados en uso tampoco; las relaciones se borran de forma directa y confirmada, mientras las aristas de fichas en papelera se ocultan; `relations:list` expone aristas con origen, destino y tipo resueltos y filtros por ficha y tipo para M2-04. | El lore se recorre en ambos sentidos sin duplicar filas; la API sirve a los backlinks y al grafo futuro; los tipos personalizados se aíslan por mundo; la simetría se deduce de etiquetas iguales y necesitaría una columna si se vuelve ambigua; los metadatos se guardan pero aún no se editan en la interfaz; la papelera y la exportación de relaciones llegan con #77 y #78. ADR 0022. |

- Referencias: ADR 0022, ADR 0019, ADR 0020, ADR 0021, #77, #78,
  `docs/manual-de-usuario.md`, `docs/base-de-datos/esquema.md` y
  `docs/calidad/plan-de-pruebas.md`.

## 2026-11-20 — Búsqueda global FTS5 y paleta de comandos (M1-05)

**Contexto.** La issue #76 necesitaba encontrar mundos, fichas y relaciones sin
conexión y concentrar la navegación y las acciones en una paleta de teclado. La
búsqueda por `instr` de las fichas no escalaba a 10.000 documentos ni ofrecía
prefijos, ranking o resaltado. Había que decidir qué se indexa, cómo se
sincroniza, cómo se toleran los errores tipográficos y qué se hace con mapas,
manuscritos y escenas, que todavía no existen.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-046 | Búsqueda global FTS5 y paleta de comandos | Migración `0006_search` aditiva con `search_documents`, FTS5 `search_fts` (unicode61, `remove_diacritics 2`, prefijos 2/3/4) y el vocabulario `search_vocabulary`; vistas por tipo y triggers en `worlds`, `entities`, `relations`, `relation_types`, `entity_tags` y `tags`; se indexan mundos, fichas y relaciones, y los tipos `map`, `manuscript` y `scene` quedan reservados en el `CHECK` para las migraciones de M2 (mapas) y M3 (manuscritos y escenas); los documentos de relación indexan etiquetas y notas, no los nombres de las fichas; la consulta usa prefijos y, si no hay coincidencia, expande términos del vocabulario con Levenshtein acotado; los filtros por mundo, tipo de documento, tipo de ficha, etiqueta y estado se combinan en SQL; `highlight` y `snippet` devuelven texto con marcadores de control, nunca HTML; recientes y favoritos se derivan de `updated_at` e `is_favorite` sin historial nuevo; `search:rebuild` reconstruye el índice en una transacción y se ofrece desde la paleta; la paleta `Ctrl+K` usa combobox/listbox, se ignora en campos editables y con diálogos abiertos, y reúne navegación, creación, tema y reconstrucción. | La búsqueda responde en menos de 150 ms con 10.000 fichas y funciona sin red; el índice se actualiza al crear, editar, borrar o restaurar y se puede reconstruir sin tocar el contenido; los filtros y el resaltado son seguros y accesibles; los triggers añaden coste a cada escritura y la optimización fina llega con M5-02; los errores en la primera letra quedan fuera de la tolerancia; la papelera de #77 deberá verificar la purga definitiva. ADR 0023. |

- Referencias: ADR 0023, ADR 0002, ADR 0004, ADR 0006, ADR 0022, #77, #78,
  `docs/manual-de-usuario.md`, `docs/base-de-datos/esquema.md`,
  `docs/base-de-datos/migraciones.md` y `docs/calidad/plan-de-pruebas.md`.

## 2026-11-21 — Invocación obligatoria de los subagentes especializados

**Contexto.** La optimización de coste del 14/11/2026 dejó opcionales la
planificación técnica, la implementación delegada y el diseño de UI. Las tareas
#67 y #68 registran `task-architect` y `tdd-ddd-architect`; las posteriores #69
y #76 no dejan constancia de ellos, y la #76 ni siquiera traía el plan detallado
que justificaba la excepción. Además, la referencia al ADR de orquestación
quedó apuntando al ADR 0009 (i18n) tras el pivote.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-047 | Routing obligatorio de subagentes | `tdd-ddd-architect` implementa todo cambio de código y `sdd-master` no implementa; `task-architect` planifica toda feature, refactor, bugfix no trivial, integración, migración, IPC, seguridad o cambio transversal y solo se omite en tarea mecánica `variant: low` con pasos cerrados; `ui-ux-designer` interviene siempre que haya UI nueva o modificada; la proporcionalidad al coste solo exime a tareas documentales y revisiones opcionales; el task file registra en `agents` el subagente de cada puerta o el motivo de `no aplica`. | La planificación, la implementación y el diseño vuelven a tener responsable verificable; el coste de contexto sube en tareas de código y se mantiene en cero en las documentales; los task files anteriores no se reescriben. ADR 0024. |

- Referencias: ADR 0024, ADR 0010, `tasks/task-local-subagent-routing.json`,
  `AGENTS.md`, `docs/proceso-sdd.md`, `docs/agentes.md`,
  `.opencode/agents/sdd-master.md` y `.opencode/skills/repo-map/SKILL.md`.

## 2026-11-21 — Dirección visual v2 (M1.5-01)

**Contexto.** La aplicación ya cubre mundos, fichas, tipos, etiquetas, relaciones
y búsqueda, pero la interfaz se percibe como un gestor de bases de datos. El
usuario revisó la aplicación y un informe externo de UX/UI y aprobó una lectura
contemporánea de la identidad editorial: superficies neutras, verde bosque como
acento, tipografía del sistema y jerarquía por espacio. La decisión debía quedar
por escrito antes de tocar CSS y no podía contradecir el histórico de D-026.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-048 | Dirección visual v2 | **«Estudio moderno con alma de cartógrafo»**: superficies neutras cálidas en Claro y neutras profundas en Oscuro; verde bosque como acento y arena reservada a selección o detalle; pila del sistema para la interfaz, serif OFL solo para contenido si se empaqueta y sin URLs remotas; iconos propios de trazo 1,6 px centralizados; jerarquía por espacio, tamaño, peso y contraste; bordes solo en campos, divisores, foco y superficies flotantes; una acción primaria por pantalla y secundarias en `⋯` o paleta; documento antes que formulario; Mica solo como spike opcional de Windows 11 con fallback opaco y sin Acrylic detrás de texto. Se mantienen dos temas, tokens en tres capas, ventana 1024×700, AA, teclado, `prefers-reduced-motion` y offline. | La app gana una lectura de herramienta creativa sin perder la identidad editorial; baja el ruido de bordes, radios y botones; la migración se reparte entre #125–#133 y conserva los tokens persistidos de tipos de entidad (`moss`, `ochre`, `danger`, `prussian`); la serif de contenido queda condicionada a empaquetar una OFL; el riesgo principal es la regresión visual y de contraste, cubierto por los tests de tokens y la auditoría de #133. ADR 0025. |

- Referencias: ADR 0025, ADR 0006, ADR 0009, ADR 0010, ADR 0024, #123, #125,
  #126, #127, #128, #129, #130, #131, #132, #133,
  `docs/diseno/sistema-de-diseno.md` y `docs/plan-desarrollo.md`.

## 2026-11-23 — Editor mínimo y menciones `@` / `[[ ]]` (M1.5-08)

**Contexto.** El editor de la descripción heredado de #74 mostraba once
controles y solo permitía enlazar fichas con un diálogo. La dirección visual v2
pedía menos barra y más documento, y M3 necesitaba un editor reutilizable sin
reimplementarlo. La issue #131 debía reducir la barra, añadir un typeahead de
menciones con teclado y accesibilidad completa, y no cambiar datos, IPC ni
esquema: la mención ya era un enlace interno validado. La duda principal era si
usar `@tiptap/suggestion` o un plugin propio, y cómo anunciar un
`contenteditable` multipárrafo como combobox sin romper axe.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-049 | Editor mínimo, menú Formato y menciones | Typeahead con **plugin propio sobre `@tiptap/pm`** en `components/editor/extensions/mention.ts`, sin `@tiptap/suggestion`, porque hacen falta dos disparadores con límites distintos (`@` tras inicio, espacio o puntuación; `[[` en cualquier posición), cierre por `]`, control del foco y anuncio de resultados. **Barra mínima permanente de cinco acciones** —Negrita, Cursiva, Formato, Enlace y Mención— y el resto en el menú **Formato** (Párrafo y Título 1–3 como `menuitemradio`, listas y cita como `menuitemcheckbox`, Abrir/Quitar enlace como `menuitem` contextual); se corrige «sin barra de herramientas permanente» del sistema v2, porque lo que se retira es la barra extensa y la segunda fila. En edición el `contenteditable` es `role="combobox"` con `aria-expanded` y `aria-controls` **siempre**, `aria-autocomplete="list"`, `aria-activedescendant` solo con opción activa y **sin `aria-multiline`**; el `listbox` existe siempre, se oculta con `hidden` y `display: none`, y el foco permanece en el editor. La mención se inserta en **una transacción** como texto con marca `link` `wc-entity://<uuid>` más un espacio sin marca, sin HTML; `Escape` cierra sin borrar y `]]` **no** se acepta como cierre. El universo son las **200 fichas ya cargadas**, incluidas archivadas y borradores, sin consulta por tecla ni estado de carga. Se descartan `BubbleMenu` y los comandos `/`. Componente reutilizable `RichTextEditor` para #85 y `@tiptap/core` como dependencia directa, ya presente en el árbol y MIT. | La barra deja de competir con el texto y hay una sola forma de insertar una mención; el documento guardado sigue siendo el mismo y no hay migración, IPC ni canal nuevo; el patrón combobox es verificable con axe y teclado, a costa de retirar `aria-multiline` y mantener el `listbox` montado; la búsqueda es parcial en mundos con más de 200 fichas, limitación conocida; el plugin propio pasa a mantenerse en el proyecto; M3 reutiliza barra, menciones y accesibilidad sin reimplementarlas. ADR 0026. |

- Referencias: ADR 0026, ADR 0007, ADR 0021, ADR 0023, ADR 0025, #74, #85,
  #123, #129, #131, `docs/diseno/editor-issue-131.md`,
  `docs/diseno/sistema-de-diseno.md` y `docs/manual-de-usuario.md`.

## 2026-11-24 — Preferencias de interfaz persistentes (#132, M1.5)

**Contexto.** El tema, la barra lateral, el panel de propiedades, su ancho, las
secciones de la ficha y el último destino de «Continuar» vivían en memoria. Al
cerrar la aplicación se perdían y el tema volvía a Claro. La issue #132 pedía
persistirlos sin parpadeo y sin exponer canales inseguros, con un restablecimiento
que no borrara datos de dominio y con una base reutilizable por Ajustes (#79).
Las dudas eran dónde guardarlos, cómo leerlos antes del primer pintado y si la
última vista debía restaurarse.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-050 | Preferencias de interfaz persistentes | Claves `ui.*` en `app_settings`, **una fila por preferencia** y valor JSON: `ui.theme`, `ui.rail-collapsed`, `ui.entity-view`, `ui.last-view` y `ui.recent-location`. **Tres canales** nominativos (`preferences:get`, `update` y `reset`) con Zod estricto, revalidación en el servicio, guardas `isUiPreferences` en el preload y API congelada; sin `sendSync`, `invoke` genérico, `localStorage` ni red. **Bootstrap sin parpadeo:** el main lee el tema antes de crear la ventana y aplica `nativeTheme` y un fondo exactamente igual a `--bg` (`#f6f4ef`/`#141715`); la ventana se muestra al coincidir `ready-to-show` y `did-finish-load`, con fallback de 2.500 ms; el renderer fija `data-theme` antes de `createRoot`, con timeout de 1.500 ms y descarte de respuestas tardías. **Reset limitado** al prefijo `ui.` con `GLOB` sensible a mayúsculas, sin control visible hasta Ajustes (#79), que devuelve los defectos y se adopta en caliente. **Sin auto-restauración de vista:** la app abre siempre en Inicio y «Continuar» persiste el último mundo o ficha. **Modo seguro:** lectura con defectos, escritura fallida y tema aplicado al cromo. Sin migración nueva ni dependencias. | La interfaz arranca como se dejó, sin destello ni saltos de layout; las preferencias entran en las copias y una restauración las recupera; el reset no puede borrar mundos, fichas, imágenes, relaciones, copias ni migraciones; Ajustes reutiliza contrato, servicio y hook; el ámbito es global y no por ficha; un fallo de escritura no anuncia ni revierte la sesión; el parseo sin cota es un residual LOW local. ADR 0027. |

- Referencias: ADR 0027, ADR 0004, ADR 0006, ADR 0016, ADR 0021, ADR 0025,
  #123, #129, #132, #79, #133, `docs/diseno/sistema-de-diseno.md`,
  `docs/persistencia.md`, `docs/base-de-datos/esquema.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-24 — Cierre de M1.5: auditoría visual (#133, M1.5-10)

**Contexto.** La issue #133 cierra la etapa de diseño con una auditoría
transversal de las pantallas existentes: ruido de cajas heredadas, revisión en
Claro y Oscuro a 1024, 1280 y 1600 px, accesibilidad, textos, navegación y
rendimiento. No introduce ninguna decisión nueva de producto ni de arquitectura:
la dirección v2 ya está en D-048/ADR 0025, y el criterio de ruido, la
clasificación de superficies y los tokens exactos viven en el contrato
[`auditoria-visual-issue-133.md`](diseno/auditoria-visual-issue-133.md) (parte A)
y en la sección 17 de [`sistema-de-diseno.md`](diseno/sistema-de-diseno.md).

- El contrato separa defecto v2, ruido objetivo y mejora estética diferible, con
  la tabla de selectores y sus tokens; no añade tokens, dependencias ni servicios.
- Correcciones C1–C8 y C10 sin cambios de datos, IPC ni migraciones; C9 quedó sin
  aplicar porque la medición no mostró desbordamiento en `.wc-filters`.
- Evidencia: 88 celdas de matriz y 10 capturas extra, axe 0/0/0, 64 pares de
  contraste dentro de mínimo, 129 paradas de foco por tema con orden DOM, 0
  desbordamientos y 0 ruido.
- Hallazgos diferidos: F1 se corrigió dentro de la confirmación del gestor de
  tipos y su solución sistémica (avisos en la top layer de los diálogos modales)
  queda en #144; F2 (módulo actual no interactivo) queda en #93.
- Referencias: #133, #144, #93, ADR 0025, `docs/diseno/sistema-de-diseno.md` y
  `docs/diseno/auditoria-visual-issue-133.md`.

## 2026-11-24 — Papelera y versiones de contenido (#77, M1-06)

**Contexto.** Desde #72 a #76 el contenido se borraba de forma lógica
(`deleted_at`) y las vistas y la búsqueda ya excluían lo borrado, pero no había
una forma visible de recuperarlo: los textos prometían una papelera futura y las
copias eran la única red documentada. La descripción de las fichas, con
autoguardado de 700 ms, podía destruir un texto largo sin vuelta atrás. Además,
`activity_log` no tiene `ON DELETE CASCADE`, `assets` aún no tiene clave foránea a
`worlds` (#116) y el manifiesto de copia v2 es un contrato cerrado. La issue #77
pedía ver, restaurar, purgar con copia y versionar la descripción sin duplicar
reglas ni tocar assets. El usuario aprobó las ocho recomendaciones del plan
(D1–D8).

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-051 | Papelera, versiones de contenido y copia previa a la purga | **Papelera global** de mundos, fichas y tipos personalizados con listado por cursor, restauración a su mundo y tipo originales y motivos de dominio (`not-found`, `already-restored`, `world-in-trash`, `type-unavailable`). **Purga individual y vaciado** con confirmación explícita, copia `pre-purge` verificable (tamaño, SHA-256, `integrity_check`, `user_version`) en el manifiesto v2 sin subir `formatVersion`, y transacción con orden explícito —`activity_log` primero al purgar un mundo—; si la copia falla, no se borra nada. **Assets intactos:** ni filas ni archivos de `assets` se borran en #77; su cuarentena y la FK `assets.world_id` llegan con #116. **Versiones de la descripción** con ráfagas de 5 minutos que guardan el estado saliente, 20 automáticas por ficha con retención de 90 días, 50 manuales con etiqueta obligatoria y sin caducidad, y origen `restore` protegido que conserva el estado actual antes de aplicar una versión. **Migración `0007_trash_versions` aditiva** con `entity_versions`, índices `entities_deleted_idx` y `entity_types_deleted_idx`, `user_version` 8 y rollback de referencia. **Siete canales IPC** (`trash:list`, `restore`, `purge` y `empty`, y `versions:list`, `create` y `restore`) con Zod estricto, literales de confirmación, guardas en el preload y servicios `unavailable` en modo seguro. **Vista Papelera** en el rail e **historial local no persistido** dentro de la ficha. | Lo borrado se recupera y lo purgado deja una copia recuperable; la purga es segura por construcción y respeta `activity_log`; los assets compartidos no se destruyen y quedan huérfanos a propósito hasta #116; el autoguardado no genera una versión por pulsación y restaurar nunca destruye el texto actual; la papelera no caduca sola y restaurar un mundo no restaura en cascada sus fichas o tipos ya borrados; #78 exporta solo contenido vivo en mundos vivos e incluye las versiones de las fichas exportadas; M2 y M3 reutilizan el patrón. Sin dependencias nuevas ni coste. ADR 0028. |

- Referencias: ADR 0028, ADR 0012, ADR 0016, ADR 0019, ADR 0021, #77, #78, #116,
  `docs/base-de-datos/esquema.md`, `docs/persistencia.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-25 — Exportación e importación de mundos (#78, M1-07)

**Contexto.** Las copias automáticas solo guardan la base SQLite y no incluyen
los assets, así que no bastaban para llevar un mundo a otra instalación ni para
recuperar las imágenes si se perdía la carpeta de datos. La issue #78 pedía un
formato abierto, versionado e inspeccionable sin la aplicación, y una
importación capaz de aceptar archivos no confiables sin tocar los datos
existentes. El usuario aprobó el plan de `task-architect` con las decisiones
D1–D11; D4 se aprobó con el doble de los límites propuestos. No hay migración:
`user_version` sigue en 8.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-052 | Exportación e importación de mundos | **ZIP abierto `world-craft-world` v1** con `manifest.json`, `world.json` y `assets/<uuidv7>.webp`; `formatVersion: 1`, `schemaVersion` = `user_version`, `assetsIncluded: true`, recuentos, avisos y `files` con `path`, `size` y `sha256`; `world.json` con `world`, `entityTypes` (`entity-types.v1`), `relationTypes` (`relation-types.v1`), `tags`, `assets`, `entities` con `versions`, `gallery`, `imageAssetId`, `attributes` y `tagNames`, `relations` y `coverAssetId`. **Solo contenido vivo de mundos vivos**, siempre con assets y con las versiones de las fichas exportadas; sin papelera, `activity_log`, FTS5, preferencias, miniaturas, assets no referenciados, IDs internos de tipos del sistema, `description_text`, `relative_path`, fechas de borrado/archivo, rutas del sistema ni bloques futuros. **Importación siempre como mundo nuevo:** todos los IDs internos se regeneran, las referencias se remapean y el slug global se resuelve con `-2`, `-3`… sin fusionar ni sobrescribir. **`yauzl@^3.4.0`** para leer y **`yazl@^3.3.1`** para escribir (MIT; `pend` y `buffer-crc32` MIT), externalizadas y con licencias; se descartan `fflate`, `jszip` y `adm-zip`. **`utilityProcess`** (`out/main/transfer-worker.cjs`) para ZIP/JSON/assets y proceso principal para SQLite; una operación a la vez, progreso por `transfer:event` y `saving` no cancelable. **Staging** en `imports/.tmp/<operationId>` y `assets/.tmp/<operationId>/<worldId>`; **transacción única**, `rename` del directorio de assets antes del commit, rollback y limpieza al arrancar; sin copia previa porque la importación solo añade. **Límites D4:** 8 GiB de ZIP, 16 GiB descomprimidos, 10.000 entradas, 256 MiB de `world.json`, 16 MiB de manifiesto, 50.000 fichas, 500.000 versiones, 300.000 relaciones, 5.000 etiquetas, 1.000 tipos de entidad, 1.000 tipos de relación, 8.000 assets y 140 caracteres de ruta; se mantienen los límites por registro y el ratio de compresión 100:1 solo en importación. **Saneo con avisos** de enlaces, referencias, galería, portada, tipos, etiquetas, relaciones y versiones. Tres canales nuevos (`transfer:exportWorld`, `transfer:importWorld` y `transfer:cancel`) y la acción «Exportar mundo…» en el mundo e «Importar mundo…» en Inicio y Mundos. Sin migración: `user_version` sigue en 8. | Las copias automáticas siguen conteniendo solo SQLite; la exportación incluye los assets y sirve como recuperación manual en otra instalación. La importación es aditiva y transaccional: un fallo o una cancelación antes de `saving` no deja mundo ni filas parciales. Los assets se re-codifican y se les regenera la miniatura; los checksums y el Zod estricto detectan paquetes manipulados. Un crash entre el `rename` de assets y el commit deja assets huérfanos sin mundo parcial hasta #116; los ZIP grandes pueden tardar y `saving` no se cancela; el worker no tiene sandbox adicional; el `.partial` de exportación queda junto al destino si el proceso muere; `writeImportPlan` serializa antes de comprobar el tamaño; un manifiesto con `schemaVersion` superior al `user_version` instalado se rechaza con `TRANSFER_FORMAT_UNSUPPORTED` antes de leer `world.json` o extraer assets, y los esquemas 7/8 se aceptan. El detalle está en el ADR 0029 y en `docs/formato-de-exportacion.md`. |

- Referencias: ADR 0029, ADR 0012, ADR 0016, ADR 0017, ADR 0019, ADR 0020,
  ADR 0021, ADR 0022, ADR 0023, ADR 0028, #66, #72–#78, #116,
  `docs/formato-de-exportacion.md`, `docs/persistencia.md`,
  `docs/arquitectura.md`, `docs/base-de-datos/esquema.md`,
  `docs/continuidad.md`, `docs/calidad/plan-de-pruebas.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-26 — Ajustes, datos y borrado total (#79, M1-08)

**Contexto.** La API de preferencias de #132 ya guardaba el tema, el rail, el
panel y la vista, pero no tenía pantalla ni restablecimiento visible. La
exportación de #78 resolvía un mundo, no una biblioteca completa, y las copias
automáticas no incluían assets. La issue #79 pedía una pantalla de Ajustes y
control sobre los datos: abrir carpetas, medir el disco, exportar todo, gestionar
huérfanas y eliminar todos los datos con copia recuperable. El usuario aprobó el
plan de `task-architect` con D1–D6 y la opción D2-B (biblioteca con copia
completa de SQLite), que elevó la issue a `size: l`. No hay migración:
`user_version` sigue en 8.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-053 | Ajustes, datos, biblioteca total y borrado con copia previa | **Ajustes consume #132** sin almacenamiento paralelo, con el orden Apariencia → Idioma → Atajos → Actualizaciones → Datos → Restablecer preferencias, entrada en el pie del rail, comando de paleta y hash `#/settings`; `lastView` incluye `settings` pero la app sigue abriendo en Inicio. **Apariencia por presets:** `ui.density` (`comfortable`/`compact`) y `ui.font-scale` (`small`/`normal`/`large`) aplicados como atributos y tokens antes de `createRoot`, sin `font-size` raíz, `zoom` ni `transform`; «Restablecer apariencia» usa `update` con los defectos y no `reset`. **Servicio de datos** en `src/main/data/` con siete canales (`data:getSummary`, `getUsage`, `openFolder`, `exportAll`, `deleteAll`, `planOrphans` y `purgeOrphans`), Zod estricto, API `window.worldCraft.data` y solo enums al renderer; una mutación a la vez con `DATA_BUSY`. **Carpetas por enum** (`data`, `assets`, `backups`, `logs`, `imports`, `exports`) con validación `lstat`/`realpath` y sin rutas en el renderer. **Uso de disco acotado** a 100 000 entradas y 4 s, con categorías que coinciden con el borrado y marca `partial`. **Huérfanas** con el plan y la purga de #66, token `purge-orphans` y copia verificable. **Biblioteca `world-craft-library` v1**: `manifest.json`, `settings.json`, `database/world-craft.sqlite` y `worlds/<slug>.zip` por mundo vivo con el formato #78; la base es una copia **completa** y verificada que incluye papelera, actividad y preferencias (también `lastView` y `recentLocation`), mientras los paquetes de mundo las excluyen; `settings.json` no guarda esos dos últimos; exportación todo-o-nada con `.partial`, espacio libre, relectura y `rename`; sin copias automáticas ni huérfanas; la importación sigue siendo mundo a mundo. **Borrado total** con frase **ELIMINAR TODO**, token `delete-all-data`, casilla «Conservar también las copias» desmarcada por defecto, copia `backups/pre-delete/<timestamp>/` con base v2 `pre-delete`, `assets/` verificado con `assets-manifest.json` y `recovery.json`; sin copia válida no se borra nada; se cierran las raíces y se borran temporales → base → assets → logs → copias, conservando `pre-delete`, `userData` desconocido, `.updaterId` y la instalación; resultado `deleted`/`partial` y reinicio a los 750 ms; la copia `pre-delete` no se ofrece en la restauración guiada y se recupera a mano. **Sin migración** (`user_version` 8), sin dependencias nuevas, sin red y sin telemetría; el contrato de log `data.operation` no admite rutas, IDs, nombres ni contenido. | Ajustes deja de ser previsto y la apariencia se aplica sin destellos; la biblioteca total permite recuperar o llevar la base completa, la actividad y las preferencias, y cada mundo con sus imágenes; el borrado no puede ejecutarse sin copia y no desinstala; las carpetas no exponen rutas y el uso de disco no promete espacio que no se libere; la purga no toca imágenes referenciadas; la restauración de `pre-delete` es manual y puede dejar imágenes rotas si se copia solo la base; el borrado no es atómico y puede quedar `partial`; la exportación no se cancela y puede ser grande; la importación total y la restauración guiada desde Ajustes quedan para issues futuras. El detalle está en el ADR 0030. |

- Referencias: ADR 0030, ADR 0006, ADR 0012, ADR 0016, ADR 0017, ADR 0025,
  ADR 0027, ADR 0028, ADR 0029, #66, #67, #77, #78, #79, #116, #132, #133,
  `docs/persistencia.md`, `docs/formato-de-exportacion.md`,
  `docs/arquitectura.md`, `docs/diseno/sistema-de-diseno.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-26 — Descripción enriquecida del mundo y formato portable v2 (#114)

**Contexto.** La descripción del mundo era texto plano desde #72, mientras que
las fichas ya usaban desde #74 un documento ProseMirror validado con el editor
mínimo de #131 y sus menciones `@` / `[[ ]]`. La issue #114 pedía dar al mundo el
mismo editor sin perder los textos existentes, sin romper la búsqueda FTS5 ni el
formato portable de #78, y sin duplicar el editor. El usuario aprobó el plan de
`task-architect` el 2026-11-26 con un límite de **4.000 caracteres de texto
plano** en lugar de los 50.000 de las fichas; la issue pasó de `size: s` a
`size: m` y la migración y la UI entraron juntas.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-054 | Descripción enriquecida del mundo y formato v2 | **`worlds.description` guarda un documento ProseMirror validado** con el mismo esquema cerrado que las fichas (alias `WorldRichTextDocument`); nueva columna **`worlds.description_text`** con el texto plano derivado, calculado en el proceso principal y usado por la vista `search_world_documents`; la búsqueda nunca indexa JSON. **Límites:** 4.000 caracteres de texto plano (`WORLD_DESCRIPTION_TEXT_MAX_LENGTH`) y 200.000 de JSON (`WORLD_DESCRIPTION_JSON_MAX_LENGTH`); contador, error y bloqueo se calculan sobre el texto extraído. **Mismo editor de #131:** barra de tres controles en creación (Negrita, Cursiva, Formato) y cinco en edición (más Enlace y Mención), roles `combobox`/`textbox`/lectura, sin bifurcar el editor ni las menciones. **Enlaces `wc-entity://` solo a fichas vivas del mismo mundo;** en creación se rechaza cualquier enlace y el proceso principal es la autoridad. **Duplicar degrada los enlaces a texto** conservando el texto y recalculando `description_text`; las fichas no se copian. **Sin `CHECK` JSON en `worlds`** porque obligaría a reconstruir la tabla raíz referenciada por assets, activity_log, entity_types, entities, tags, relations, search_documents y sus triggers; se compensa con Zod en el IPC, validación de dominio, esquema cerrado del editor y lectura tolerante desde `description_text`. **Migración `0008_world_description`:** copia previa verificable, `description_text`, conversión de cada línea no vacía en un párrafo con `json_object`/`json_group_array` y `group_concat(... ORDER BY ordinal)`, normalización CRLF/CR y tabuladores, descarte de líneas vacías o de solo espacios, recreación de la vista, repoblación de `search_documents` y `rebuild` de FTS5; `user_version` pasa a **9**; rollback de referencia que degrada a texto plano, elimina la columna, restaura vista y triggers de `0006` y deja `user_version` 8, perdiendo formato y enlaces pero no el texto. **Formato portable `world-craft-world` v2:** `world.description` es documento o `null`, el manifiesto acepta `formatVersion` 1 y 2 y escribe 2, un paquete v1 convierte su texto a párrafos al leerlo, un `formatVersion` mayor que 2 se rechaza con `TRANSFER_FORMAT_UNSUPPORTED`, los enlaces se remapean y los irresolubles se cuentan como `broken-entity-link`, `schemaVersion` viaja como `user_version` (9) y `description_text` sigue fuera del paquete y se recalcula. La **biblioteca total** `world-craft-library` v1 no cambia su versión y consume paquetes v2. **Sin canales IPC nuevos**, sin dependencias y sin red. | El mundo deja de tener una descripción prevista y comparte editor, formato y menciones con las fichas; la búsqueda sigue leyendo texto legible; los textos existentes se conservan párrafo a párrafo con copia previa y rollback documentado; los paquetes v1 de #78 se siguen importando; duplicar no deja enlaces al mundo original. La migración toca datos y el rollback pierde formato y enlaces; un texto heredado de más de 4.000 caracteres debe acortarse para volver a guardarse; sin `CHECK` JSON el riesgo es local y se compensa con validación; el esquema recursivo no limita profundidad (LOW heredado); el lector de biblioteca debe aceptar paquetes v1 y v2. El detalle está en el ADR 0031 y en `docs/formato-de-exportacion.md`. |

- **Relación con D-052:** D-054 **actualiza parcialmente** la exportación de
  mundos de D-052 al subir `formatVersion` a 2 y aceptar la lectura de v1, pero
  **no la supersede del todo**: el formato abierto `world-craft-world`, la
  importación siempre como mundo nuevo, el remapeo de IDs, los límites y los
  avisos de D-052 siguen vigentes. La biblioteca total de D-053 conserva su
  `world-craft-library` v1.
- Referencias: ADR 0031, ADR 0002, ADR 0007, ADR 0009, ADR 0012, ADR 0016,
  ADR 0026, ADR 0029, ADR 0030, #72, #74, #77, #78, #79, #114, #115, #116, #131,
  `docs/diseno/mundo-descripcion-issue-114.md`,
  `docs/base-de-datos/migraciones.md`, `docs/base-de-datos/esquema.md`,
  `docs/formato-de-exportacion.md`, `docs/persistencia.md`,
  `docs/arquitectura.md`, `docs/diseno/sistema-de-diseno.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-27 — Portada del mundo: selector compartido y retención (#115)

**Contexto.** Desde #72 la tabla `worlds` admite `cover_asset_id`, pero no había
forma de elegirlo: el formulario anunciaba una función futura y la cabecera solo
mostraba la portada si ya existía. La ficha sí tenía un selector de imágenes
propio. #115 pedía elegir, cambiar y quitar la portada sin duplicar el selector y
sin borrar imágenes del usuario. El contrato visual se aprobó en
`docs/diseno/mundo-portada-issue-115.md`.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-055 | Portada del mundo, selector compartido y retención | **Una sola portada por mundo** en `worlds.cover_asset_id`, siempre una imagen del propio mundo (`world_id` y `kind = 'image'`), validada en el proceso principal; el renderer solo envía IDs y un asset ajeno, inexistente o que no sea imagen se rechaza con `INVALID_INPUT`. **Selector compartido** `AssetPickerDialog` extraído de la ficha: miniaturas `wc-asset://thumb`, `aria-pressed`, insignia **Portada** con check y estados de carga, vacío y error; la ficha y el mundo usan el mismo componente y los mismos textos. **Guardado por contexto:** en la página del mundo se persiste al elegir o quitar con `worlds:setCover` (respuesta `WorldDetail`, aviso global y refresco de biblioteca y actividad); en el formulario la portada es parte del formulario y solo se guarda con **Guardar cambios**, mientras **Cancelar** la descarta. En creación no hay control ni selector, solo la explicación. **Retención:** cambiar o quitar la portada no borra la fila ni los archivos del asset anterior; queda disponible para volver a elegirla y la purga de huérfanos no toca assets con fila. Quitar la portada no pide confirmación. **Encuadre 1:1 centrado** con recorte (`object-fit: cover`), sin zoom ni editor de recorte; todas las miniaturas usan `thumb`. **Importación inmediata:** las imágenes importadas desde el selector se guardan en el mundo aunque se cancele el formulario. **Sin migración ni dependencias nuevas:** la columna y su FK `RESTRICT` ya existían. **Diálogos anidados:** `Dialog` solo atiende `close` cuando el evento nace en su propio `<dialog>`, de modo que cerrar el selector de portada o el enlace del editor no cierra el formulario padre. | La portada deja de ser una función prevista y no duplica el selector de la ficha; la página refleja el cambio al instante y el formulario permite arrepentirse sin perder la portada anterior. Nada se borra al cambiar o quitar una portada, y la purga de imágenes respeta cualquier asset con fila. El encuadre es determinista y no hay recorte ajustable en #115. Un asset de otro mundo nunca se muestra mezclado. Las imágenes importadas desde el formulario sobreviven a la cancelación del mundo, comportamiento aprobado y documentado. El arreglo de `Dialog` beneficia también al diálogo de enlace del editor y no abre un bypass de `dismissible` ni de `defaultPrevented`. |

- **Relación con D-042 y ADR 0019:** D-055 **completa** la portada nullable que
  D-042 dejó preparada y usada solo como visualización; **no supersede** el CRUD,
  la actividad, el borrado lógico ni el resto de reglas de mundos de ADR 0019.
- **Relación con D-022, D-044 y ADR 0005:** la portada consume el servicio de
  assets, el protocolo `wc-asset://` y la importación existentes; **no supersede**
  el modelo de assets ni crea un canal nuevo de assets. La ficha conserva su
  autoridad de portada en el panel y solo migra al selector compartido.
- Referencias: ADR 0005, ADR 0019, ADR 0028, #66, #72, #74, #77, #79, #114, #115,
  #116, `docs/diseno/mundo-portada-issue-115.md`,
  `docs/diseno/sistema-de-diseno.md`, `docs/arquitectura.md`,
  `docs/persistencia.md` y `docs/manual-de-usuario.md`.

## 2026-11-27 — Integridad de assets: FK a mundos y cuarentena (#116, M1-11)

**Contexto.** Desde #66, `assets.world_id` no tenía clave foránea porque `worlds`
aún no existía; #72 creó la tabla raíz y la FK inversa de la portada, pero dejó
la relación assets → mundos sin restricción. #77 purgaba mundos sin tocar los
assets, de modo que cada purga dejaba filas y archivos huérfanos que ninguna
vista mostraba. SQLite no podía reconstruir `assets` con FKs activas sin que
`DROP TABLE` disparara `RESTRICT`, `SET NULL` y `CASCADE`; el runner aplicaba
el lote con FKs activas dentro de una transacción y el pragma no se puede
cambiar dentro de ella. El usuario aprobó las decisiones B1–B5: cuarentena con
auditoría, rechazo `assets-in-use`, FKs desactivadas con `foreign_key_check`,
aviso condicional en Ajustes y cuarentena al purgar un mundo.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-056 | Integridad de assets: FK, cuarentena y purga | **Migración `0009_assets_world_fk`:** reconstruye `assets` con `world_id → worlds(id) ON UPDATE no action ON DELETE restrict`, conserva columnas, `CHECK` e índices, copia solo las filas cuyo mundo existe (incluidos mundos en papelera) y mueve a `assets_quarantine` las huérfanas con `reason = 'world-missing'`; audita en `assets_quarantine_references` las referencias visibles (`worlds.cover_asset_id`, `entities.image_asset_id` y `entity_gallery.asset_id` con su `position`) antes de poner portadas e imágenes a `NULL` y borrar las filas de galería; añade `worlds_cover_asset_idx` y `entities_image_asset_idx`; `user_version` pasa a **10**. **Runner:** exige `foreign_keys = ON`, rechaza llamadas dentro de una transacción, desactiva las FKs **fuera** de la transacción, ejecuta `PRAGMA foreign_key_check` antes del commit y restaura y verifica `foreign_keys = ON` en el `finally`; cualquier violación revierte el lote con `DB_MIGRATION_FAILED`. **Cuarentena:** `assets_quarantine` guarda metadatos (incluidos `reason` y `quarantined_at`) sin FK a `worlds`; `assets_quarantine_references` guarda la auditoría con FK en cascada. Los archivos no se mueven ni se borran y la ruta relativa se conserva. **Purga:** un asset está en uso si una fila superviviente lo referencia; `purgeWorld` comprueba antes de la copia y dentro de la transacción, rechaza con `assets-in-use`, limpia la portada del propio mundo y mueve sus filas a cuarentena con `reason = 'world-purged'` antes de borrar el mundo; el vaciado calcula un punto fijo de mundos purgables, resuelve cadenas y ciclos y cuenta los bloqueados en `skipped`; si no se purga nada y hay `skipped`, la interfaz no dice «la papelera ya estaba vacía». **Huérfanos:** `planOrphanCleanup` solo considera referenciadas las filas de `assets`, así que los archivos en cuarentena aparecen como no referenciados y solo se eliminan con la purga de imágenes huérfanas, con confirmación y copia verificada. **Contratos y UI:** `assets-in-use` en `TrashPurgeFailure`; `DataCounts.quarantine { assets, references }`; aviso pasivo en Ajustes → Datos → Imágenes huérfanas solo con `references > 0`, que habla de «vínculos» y no promete recuperación; sin canales IPC nuevos. **Formato:** `schemaVersion` 10, `world-craft-world` v2 con lectura de v1; las filas en cuarentena no se exportan y la copia completa de SQLite de la biblioteca sí las incluye. **Rollback:** archivo de referencia que deshace la FK, devuelve las filas de cuarentena, restaura referencias auditadas, elimina tablas e índices y deja `user_version` 9; la vía segura sigue siendo la copia pre-migración. | La base impide assets sin mundo y mundos con assets referenciados; el borrado lógico sigue funcionando. Filas y archivos válidos se conservan y cada huérfano queda auditado. La purga nunca elimina un asset en uso y distingue «no había nada» de «se conservaron elementos en uso». Los archivos de un mundo purgado siguen en el equipo y solo se eliminan desde el análisis de huérfanos con copia. El runner no puede confirmar un lote con violaciones ni dejar las FKs desactivadas. La cuarentena crece sin límite y no se limpia en esta entrega; el aviso es histórico y `references` cuenta vínculos, no imágenes distintas. Sin dependencias nuevas, red ni servicios de pago. ADR 0032. |

- **Relación con D-022, D-042 y D-051:** D-056 **completa** la FK que D-022 y
  D-042 dejaron pendiente, y **desarrolla** la cuarentena y la purga que D-051
  anunció; no supersede el servicio de assets, el modelo de mundos, la papelera
  ni las copias.
- **Relación con D-052, D-053 y D-054:** el formato de mundo sigue en v2 con
  lectura de v1 y solo cambia `schemaVersion` a 10; la biblioteca total conserva
  `world-craft-library` v1 y su copia completa de SQLite incluye la cuarentena.
- Referencias: ADR 0032, ADR 0005, ADR 0016, ADR 0017, ADR 0019, ADR 0028,
  ADR 0029, ADR 0030, ADR 0031, #66, #72, #77, #78, #79, #114, #115, #116,
  `docs/diseno/assets-cuarentena-issue-116.md`,
  `docs/base-de-datos/esquema.md`, `docs/base-de-datos/migraciones.md`,
  `docs/persistencia.md`, `docs/continuidad.md`, `docs/arquitectura.md`,
  `docs/formato-de-exportacion.md`, `docs/calidad/plan-de-pruebas.md` y
  `docs/manual-de-usuario.md`.

## 2026-11-28 — Spike de mapas M2-01: GO con límites (#80, M2-01)

**Contexto.** El ADR 0008 eligió MapLibre GL JS y Terra Draw, pero dejó la
validación en un spike temprano antes de comprometer el editor. M2-01 construyó
un prototipo interno en `#/internal/maps-spike`, fuera del rail, la paleta,
`lastView` y el manual, para comprobar el motor en el build real de Electron con
`file://`, CSP estricta, worker local y sin red; las cinco geometrías; la
exportación SVG/PNG; y el rendimiento con 500 elementos. El plan fijó umbrales
go/no-go y un plan B con editor SVG propio.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-057 | Spike de mapas M2-01 | **GO con límites.** Se validan `maplibre-gl@6.20.0`, `terra-draw@1.40.0` y `terra-draw-maplibre-gl-adapter@1.5.0` con worker local (`?worker&url` + `setWorkerUrl`), CSP `worker-src 'self'` e `img-src ... blob:` local, sin tiles ni contenido remoto. Terra Draw cubre punto, línea, polígono, rectángulo, círculo, selección y edición de vértices sobre tres capas 1:1 (`regions`, `paths`, `places`). Importación/exportación GeoJSON atómica con 5 MiB, 2.000 features y rechazo de `Multi*`, `GeometryCollection` y agujeros; SVG propio (Web Mercator, viewport actual, `bearing`/`pitch` 0, `evenodd`, sin etiquetas) y PNG del canvas con `preserveDrawingBuffer`. El guardado del laboratorio usa solo `mapsSpike:saveExport`, acotado a `userData/data/spike-maps`, nombre generado, Zod, `wx`, sin rutas al renderer y modo seguro inerte. Medición: carga 500 46–63 ms, paneo p95 16,8–16,9 ms, SVG 13,7–23,6 ms y 141–144 kB, PNG 60–84 ms y 319–327 kB, long tasks 0; todos los umbrales se cumplen. Se mantiene la exclusión de antigüedad de `maplibre-gl@6.20.0` (MEDIUM aceptado) y se retira cuando la política la considere madura o, como muy tarde, en M2-02, donde se evalúa bajar a `6.19.0` si no aporta un arreglo imprescindible. El prototipo no se presenta como función de producto y el plan B (editor SVG propio) no se activa. | El editor de mapas puede abrirse en M2-02 con una base validada y límites explícitos: SVG v1 sin etiquetas, `Multi*`/agujeros no editables, dibujo y selección solo con ratón, 2.000 pendiente de medir, `preserveDrawingBuffer`, exportaciones sin retención, aviso de chunk >500 kB, redacción de rutas incompleta (LOW), allowlist estática de hosts (LOW) y TOCTOU local (LOW). Sin cambios en SQLite, assets, copias, preferencias ni manual. |

- **Relación con D-028 y ADR 0008:** D-057 **valida** la elección de MapLibre y
  Terra Draw; **no la supersede**. La exportación SVG propia y el PNG siguen el
  camino previsto en 0008, y las limitaciones se trasladan a M2-02.
- **Relación con D-024 y ADR 0004:** el canal `mapsSpike:saveExport` respeta la
  allowlist, Zod, el remitente confiable y la ausencia de rutas en el renderer.
  Es un canal de laboratorio, no de producto.
- **Relación con D-030 y ADR 0010:** el spike añade seis E2E del laboratorio,
  pruebas unitarias, de componentes y de integración; la suite queda en 852
  unitarias (5 omitidas), 308 de componentes y 265 de integración (1 omitida).
- Referencias: ADR 0033, ADR 0008, ADR 0004, ADR 0010, #80,
  `docs/mapas/spike-m2-01.md`, `tasks/task-issue-80.json`,
  `docs/arquitectura.md`, `docs/calidad/plan-de-pruebas.md`,
  `docs/continuidad.md`, `docs/plan-desarrollo.md`, `CHANGELOG.md`,
  `THIRD-PARTY-NOTICES.md`, `resources/licenses/` y `pnpm-workspace.yaml`.

## 2026-11-28 — Editor de mapas: alcance por fases y persistencia (#81, M2-02)

**Estado:** aceptada (ADR 0034).

**Contexto.** El ADR 0008 eligió MapLibre GL JS y Terra Draw, y el spike M2-01
(#80) cerró con GO y límites (ADR 0033): SVG v1 sin etiquetas, `Multi*` y
agujeros no editables, dibujo con ratón, 2.000 features sin medir y una
excepción de antigüedad de `maplibre-gl@6.20.0`. M2-02 (#81) nació como épica XL
con migración, dominio, IPC, editor, herramientas cartográficas, accesibilidad y
formato portable. El usuario aprobó el 2026-11-28 el plan de `task-architect`,
que recomendó dividirla en tres issues secuenciales y fijar un contrato común
antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-058 | Editor de mapas M2-02 | **Tres sub-issues secuenciales:** #153 (`M2-02a`, `variant: max`) con migración `0010_maps`, tablas, dominio, CRUD, miniatura, papelera, búsqueda, transferencia v3 y visor de solo lectura; #154 (`M2-02b`, `variant: high`) con el editor base, capas, cinco geometrías, selección/vértices, deshacer/rehacer, autoguardado y exportación/importación GeoJSON/SVG/PNG; #155 (`M2-02c`, `variant: high`) con etiquetas, snap, alineación, medida, escala, leyenda, fondo raster, teclado AA, política `Multi*`/agujeros, medición de 2.000 y exportación a extensión completa. **Documento v1 `world-craft-map`** en JSON validado con Zod: capas ordenadas para el orden Z, features planas con `layerId`, IDs estables, solo `Point`/`LineString`/`Polygon`; estilo v1 `world-craft-map-style` con colores nulos resueltos por tokens del tema; `bounds` guarda el viewport. **Persistencia:** `maps` añade `revision` (concurrencia optimista) y `feature_count` denormalizado; `map_entity_links` se difiere a #82; límites de 8 MiB de documento, 64 capas, 2.000 features, 10.000 vértices por feature y 5 MiB/2.000 features de importación. **Render:** MapLibre pinta las features confirmadas y Terra Draw solo edita la feature activa, no es el store; el documento es la fuente de verdad; exportación con diálogo nativo en el proceso principal sin rutas al renderer e importación GeoJSON atómica. **C:** etiquetas y fondo raster; `Multi*` se aplana con aviso, los agujeros se conservan como solo lectura y `GeometryCollection` se rechaza; 500 garantizados y 2.000 por medir en C; teclado AA mínimo; visor básico en A; sin ítem global «Mapas» en el rail. **`maplibre-gl`:** evaluar `6.19.0` al abrir A con la suite del spike y `verify:build`; si sigue verde, bajar y retirar la exclusión de antigüedad; si no, mantener `6.20.0` con el riesgo documentado. **Laboratorio:** `maps-spike` se retira al final de B, cuando el producto cubra la exportación. **Migración y transferencia:** `0010_maps` crea `maps`, índices, `CHECK`, vista/triggers FTS y reemplaza el trigger de borrado de mundos, con copia previa, rollback de referencia y preservación; `TRANSFER_FORMAT_VERSION` pasa a 3 con mapas y miniaturas, compatible en lectura con v1/v2. | El editor se entrega en tres pasos revisables, con el modelo de datos y el visor cerrados antes de habilitar la edición. La revisión evita sobrescrituras y el documento único evita divergencias entre MapLibre y Terra Draw. La importación es atómica y acotada, la exportación no expone rutas y el formato v3 conserva mapas y miniaturas. El SVG de B no lleva etiquetas y el fondo raster llega en C; `Multi*` pierde identidad al aplanarse y los agujeros no se editan. 2.000 no se promete hasta medirlo y la exclusión de `maplibre-gl@6.20.0` sigue como riesgo MEDIUM si falla la bajada. La migración toca el índice FTS y la miniatura añade un asset `kind: 'map'`. Sin servicios de pago, tiles ni telemetría; coste 0 €/mes. ADR 0034. |

- **Relación con D-028 y D-057:** D-058 **desarrolla** la elección de MapLibre y
  Terra Draw del ADR 0008 y los límites del spike del ADR 0033; **no los
  supersede**. El motor y las versiones se mantienen y la bajada a `6.19.0` es
  una evaluación condicionada al abrir A.
- **Relación con D-021, D-040, D-042, D-051 y D-056:** la migración `0010_maps`
  sigue el runner y las copias del ADR 0016 (D-040), la tabla raíz de mundos de
  D-042, la papelera del ADR 0028 (D-051) y la integridad de assets del ADR 0032
  (D-056); `user_version` pasa de 10 a 11 y `map_entity_links` queda para #82.
- **Relación con D-052 y D-054:** `TRANSFER_FORMAT_VERSION` pasa de 2 a 3 con
  mapas y miniaturas, mantiene la lectura de v1/v2 y actualiza `schemaVersion` a
  11; no supersede la exportación de mundos del ADR 0029 ni el formato v2 del
  ADR 0031.
- **Relación con D-024 y ADR 0004:** los canales `maps:*` entran en la allowlist
  con Zod, remitente confiable y sin rutas al renderer; el diálogo de exportación
  vive en el proceso principal y la importación es atómica.
- Referencias: ADR 0034, ADR 0004, ADR 0008, ADR 0016, ADR 0028, ADR 0029,
  ADR 0031, ADR 0032, ADR 0033, #81, #153, #154, #155, #82,
  `tasks/task-issue-81.json`, `tasks/task-issue-153.json`,
  `tasks/task-issue-154.json`, `tasks/task-issue-155.json`,
  `docs/mapas/spike-m2-01.md`, `docs/base-de-datos/esquema.md`,
  `docs/base-de-datos/migraciones.md`, `docs/persistencia.md`,
  `docs/formato-de-exportacion.md`, `docs/arquitectura.md`,
  `docs/calidad/plan-de-pruebas.md` y `docs/manual-de-usuario.md`.

> **Nota de seguimiento (2026-11-28).** La fase A de D-058 se implementó en
> #153: migración `0010_maps` (`user_version` 11), documento y estilo v1, CRUD
> por mundo, miniatura `kind: 'map'`, papelera, búsqueda, transferencia v3 y
> visor MapLibre de solo lectura. Al abrir A se evaluó `maplibre-gl@6.19.0` con
> la suite del spike, typecheck, unitarias, integración, build y `verify:build`;
> el resultado fue verde, así que la dependencia se fijó en `6.19.0` exacto y se
> retiró la exclusión de antigüedad de `pnpm-workspace.yaml`. La cláusula de
> reevaluación de D-058 queda cerrada; **la decisión de motor no cambia**. Las
> fases B (#154) y C (#155), los marcadores (#82) y `map_entity_links` siguen
> pendientes.

## 2026-11-29 — Documento y estilo de mapa v2 (#154)

**Contexto.** El documento `world-craft-map` v1 y el estilo
`world-craft-map-style` v1 del ADR 0034 bastaban para el visor de #153, pero el
editor base de #154 necesita guardar el bloqueo de una capa, darle un estilo
propio y unificar el vocabulario de tipos (`place` → `point`). Había que decidir
dónde vive el estilo por capa y cómo se migran los mapas existentes sin tocar la
base.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-059 | Documento y estilo de mapa v2 | **Documento `world-craft-map` v2:** cada capa añade `locked` y un `style` propio `{ fill, stroke, width, opacity }` con roles cerrados o `null`; los tipos pasan a `region`/`path`/`point` y `place` se migra a `point`. Las features no cambian. **Estilo `world-craft-map-style` v2:** `{ fill, stroke, width, opacity }` por familia, con lectura de v1 (`color`→`fill`/`stroke`, `strokeWidth`→`width`, `place`→`point`). **Migración de lectura v1→v2** en `parseMapDocument`/`parseMapDocumentJson`: no se reescribe la fila hasta guardar, `validateMapDocument` solo acepta v2 y una versión 3+ devuelve `MAP_DOCUMENT_UNSUPPORTED_VERSION`. **Sin migración SQL:** `0010_maps` y `user_version` 11 quedan intactas. La visibilidad de capa se persiste y es una operación con historial. Duplicar, transferir y remapear conservan `locked` y `style`; la transferencia v3 acepta v1/v2 y escribe v2; GeoJSON no guarda colores y SVG/PNG resuelven el estilo efectivo. | Los mapas v1 siguen abriéndose sin copia de base ni migración nueva. El estilo por capa viaja con la capa y no deja claves huérfanas. Un build anterior a #154 no muestra mapas v2, pero no los borra ni los convierte. El documento crece por capa y consume antes el límite de 8 MiB. Se descarta el estilo en un JSON aparte por duplicar la fuente de verdad y complicar duplicar/transferir. ADR 0035, que evoluciona el ADR 0034 sin supersederlo. |

- **Relación con D-058 y el ADR 0034:** D-059 **desarrolla** el documento y el
  estilo v1 de la fase B sin cambiar el alcance por fases, el motor, la
  persistencia ni la transferencia v3. La migración de lectura no sustituye a
  `0010_maps`.
- **Relación con D-024 y el ADR 0004:** los canales nuevos `maps:export` y
  `maps:importGeoJson` entran en la allowlist con Zod y remitente confiable; el
  diálogo nativo vive en el proceso principal y el renderer no recibe rutas.
- **Relación con D-051 y D-056:** la papelera, la purga con `pre-purge` y la
  miniatura `kind: 'map'` no cambian; el documento v2 se conserva tal cual en
  copias y transferencia.
- Referencias: ADR 0035, ADR 0034, ADR 0033, ADR 0008, #154, #155,
  `tasks/task-issue-154.json`, `docs/base-de-datos/esquema.md`,
  `docs/base-de-datos/migraciones.md`, `docs/persistencia.md`,
  `docs/formato-de-exportacion.md`, `docs/diseno/mapas-issue-154.md`,
  `docs/arquitectura.md`, `docs/calidad/plan-de-pruebas.md` y
  `docs/manual-de-usuario.md`.

> **Nota de seguimiento (2026-11-29).** La fase B está implementada en la rama
> `feat/issue-154-map-editor`: documento y estilo v2 con lectura v1, editor con
> capas, cinco geometrías, selección y vértices, historial, autoguardado y
> conflicto, exportación/importación GeoJSON, SVG y PNG, y retirada total de
> `maps-spike`. `0010_maps` sigue intacta y no hay migración SQL nueva. La
> **evidencia E2E de F7 está disponible** (suite completa **103/103** y specs de
> mapas **28/28**: `maps` 7/7, `map-editor` 15/15, `persistence` 1/1, `export`
> 3/3, `perf` 1/1 y `assets-quarantine` 1/1, con los umbrales de rendimiento
> cumplidos y apertura en frío de **968–991 ms**). **QA: PASS** en la tercera
> pasada y **seguridad: PASS con 0 HIGH**. Solo queda la publicación local.

## 2026-11-30 — Documento y estilo de mapa v3 (#155)

**Contexto.** El editor base de #154 cubre capas, dibujo, edición y autoguardado,
pero las herramientas cartográficas de #155 necesitan un sitio validado donde
guardar etiquetas y un fondo raster georreferenciado. Además, el spike (#80) y
el ADR 0034 dejaron abiertos `Multi*`, los agujeros, el teclado mínimo, la
medición de 2.000 y la exportación a extensión completa. El usuario ratificó el
2026-11-30 las decisiones del plan de `task-architect`
(`tasks/task-issue-155.json`) antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-060 | Documento y estilo de mapa v3 | **Documento `world-craft-map` v3:** cada feature puede llevar una `label` opcional `{ text 1..200, size 8..48, color rol cerrado o null, halo }`; máximo **500 etiquetas** por documento; `properties` sigue siendo solo datos del usuario. **Estilo `world-craft-map-style` v3:** `background: null` o `{ assetId, bounds { west, south, east, north }, opacity 0..1 }` para un raster local, importado como asset `kind: 'map'` y re-codificado a WebP; la referencia vive en `maps.style` (sin columna nueva ni migración SQL). **Migración de lectura v1/v2→v3** en `parseMapDocument`/`parseMapDocumentJson` y `parseMapStyle`/`parseMapStyleJson`; `validate*` solo acepta v3; `0010_maps` y `user_version` 11 intactas. **Etiquetas:** layout puro (punto, mitad de línea o centroide), overlay SVG en el editor y composición en SVG/PNG, texto escapado, sin `symbol` de MapLibre, sin glifos remotos y nunca HTML. **Fondo raster:** canales previstos `maps:importBackground` y `maps:readBackground` (bytes acotados), Blob URL + `<img>` + canvas fuera del DOM → fuente `canvas` de MapLibre; sin cambiar CSP ni `wc-asset`; fallback con `connect-src blob:` solo documentado y sujeto a enmienda futura. **`Multi*`** se aplana con aviso, los **agujeros** se conservan y renderizan en solo lectura (no se editan en Terra Draw) y `GeometryCollection` se rechaza con código propio. **2.000** se mide y el límite se decide con evidencia. **Exportación** a extensión completa con etiquetas, escala, leyenda y raster (data URL si cabe; si no, aviso), sin acumular archivos en `userData`. **Transferencia v3** sigue leyendo paquetes v1/v2 y escribe v3; la validación de escritura pasa a `parse*` donde hoy se usa el esquema v2. | El documento sigue siendo la fuente única y las etiquetas viajan, se borran y se remapean con su feature. El fondo raster no añade esquema ni relaja la seguridad: usa assets locales servidos por IPC. Los mapas de #153/#154 siguen abriéndose sin copia de base; un build anterior no lee v3 pero no toca los datos. El documento y el ZIP crecen con etiquetas y raster, y el `canvas` source puede fallar en el build empaquetado (fallback condicionado a enmienda). `Multi*` pierde identidad y los agujeros no se editan; 2.000 no se promete hasta medirlo. ADR 0036, que evoluciona los ADR 0034 y 0035 sin supersederlos. |

- **Relación con D-059 y el ADR 0035:** D-060 **evoluciona** el documento y el
  estilo v2 sin cambiar el bloqueo, el estilo por capa ni la persistencia de la
  visibilidad. La migración de lectura no sustituye a `0010_maps`.
- **Relación con D-058 y el ADR 0034:** se mantiene el alcance por fases y la
  transferencia v3; el fondo raster sigue siendo un asset local y no hay tiles,
  cuentas ni servicios remotos.
- **Relación con D-024 y el ADR 0004:** los canales `maps:importBackground` y
  `maps:readBackground` están en la allowlist de #155 con Zod, remitente
  confiable y bytes acotados; **no se habilita `fetch` en `wc-asset` ni
  `connect-src blob:`** (el fallback `image` usa `img-src blob:`, ya permitido).
- **Relación con D-051 y D-056:** el fondo raster se añade a las referencias de
  `asset-references.ts`; la papelera, la purga con `pre-purge` y la cuarentena
  siguen aplicando y un fondo ausente degrada a mapa sin fondo.
- Referencias: ADR 0036, ADR 0035, ADR 0034, ADR 0033, ADR 0008, #155, #154,
  #153, `tasks/task-issue-155.json`, `docs/adr/0036-documento-estilo-mapa-v3-etiquetas-raster.md`,
  `src/shared/maps/document.ts`, `src/shared/maps/style.ts`,
  `src/shared/contracts/maps.ts`, `src/main/trash/asset-references.ts`,
  `src/main/transfer/import/plan.ts`, `docs/persistencia.md`,
  `docs/formato-de-exportacion.md`, `docs/manual-de-usuario.md` y
  `docs/arquitectura.md`.

> **Nota de seguimiento (2026-11-30).** La decisión se registra en F0 de #155 con
> el ADR 0036 creado y la nota de seguimiento añadida a los ADR 0034 y 0035. El
> plan está aprobado y **la implementación no ha empezado**: el documento, el
> estilo, los canales de fondo, las etiquetas, la política `Multi*`/agujeros, la
> medición de 2.000 y la exportación a extensión completa se actualizarán con
> evidencia (migración probada, E2E, QA y seguridad) al cerrar la sub-issue. El
> manual §8 y `CHANGELOG.md` quedan pendientes de la implementación visible.

> **Nota de verificación (2026-11-30).** D-060 queda **implementada y
> verificada**; no se reescribe la decisión. El documento y el estilo v3 están en
> producción con `label` por feature y `background` en el estilo, lectura
> v1/v2→v3, `validate*` solo v3, `0010_maps` intacta y sin migración SQL. Los
> canales `maps:importBackground` y `maps:readBackground` están en la allowlist
> (12 canales `maps:*`) con Zod y validación de pertenencia, `kind`, MIME y
> tamaño; el fondo se pinta con fuente `canvas` y fallback `image` sin cambiar la
> CSP. La transferencia v3 lee v1/v2/v3, remapea el asset del fondo y rechaza el
> paquete si falta. La medición de 2.000 da **p95 16,8–16,9 ms, 60,2–60,6 fps y 0
> long tasks** en caliente (el p95 absoluto supera 16,67 ms en ~0,23 ms por la
> cuantización de `requestAnimationFrame`); la garantía se mantiene en **2.000**,
> no se rebaja a 1.000 y el arranque en frío no se midió. **QA: PASS** y
> **seguridad: PASS con 0 HIGH**; residuales aceptados en el ADR 0036. Manual §8,
> formato de exportación, persistencia, arquitectura, sistema de diseño, plan de
> pruebas y `CHANGELOG.md` actualizados.

## 2026-12-01 — Proceso proporcional al riesgo (`process-proporcional`)

**Contexto.** El ADR 0024 hizo obligatorias la planificación, la implementación
delegada y el diseño de UI en todo cambio de código. Con el tiempo, el flujo se
uniformó: hasta siete agentes en frío por issue, planes de 30–47 KB dentro del
task file (#125–#133), un task file de 72,5 KB (#130), la suite E2E completa
antes de cada `review` (#155 la repitió y arrastró flakes ajenos), seguridad en
renderer puro y commits de `prettier` posteriores (#114, #153, #154, #155). El
usuario pidió reducir el tiempo y el coste sin bajar la calidad donde importa.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-061 | Proceso proporcional al riesgo | **Presupuesto de artefactos:** `plan` ≤ ~4.000 caracteres, notas de `validation`/`qa`/`security` ≤ 1.200 y task file ≤ 15 KB. **Puertas por disparador:** `tdd-ddd-architect` y `qa-reviewer` en todo código; `task-architect` con módulo nuevo, IPC, esquema/migración, dependencia, decisión abierta o varios módulos; `ui-ux-designer` con UI (contrato completo solo si es nuevo); `security-champion` con superficie sensible (`src/main`, `src/preload`, `src/shared`, IPC, CSP, dependencias, datos, archivos, export/import, subidas, updater); `documentation-sync` con ADR, arquitectura, persistencia o proceso. **Pruebas:** spec E2E afectado por issue y suite completa por lote antes de fusionar en `dev`. **Troceo:** más de 2 áreas, 1 flujo E2E, 6 archivos de producción, 300 líneas de diff, 1 migración/IPC, 8 criterios o 1 sesión obliga a dividir. **Medición:** duración y agentes invocados durante 10 tareas. | Menos arranques en frío (3–4 por issue), task files legibles y menor coste por tarea. El E2E completo detecta regresiones más tarde, así que se ejecuta antes de cada fusión; el troceo añade trabajo de adopción. Se mantienen la implementación delegada, la QA obligatoria, la preservación de datos, la seguridad de Electron, el manual visible, el local-first y las PR contra `dev`. ADR 0037. |

- **Relación con D-047 y el ADR 0024:** D-061 **revisa** los puntos 2 y 3 del
  ADR 0024 (planificación y UI obligatorias en todo código) y conserva la
  implementación delegada y el registro verificable en `agents`. No vuelve
  opcional la implementación ni la QA.
- **Relación con D-030 y el ADR 0010:** la pirámide de pruebas se mantiene; el
  cambio es de cadencia (spec afectado por issue, suite completa por lote) y de
  alcance (la matriz de UI vive en sus specs).
- **Relación con D-050 y el ADR 0027:** sin cambios en preferencias ni temas; el
  ahorro viene de invocar y releer menos, no de cambiar el modelo a mitad de
  sesión.
- Referencias: ADR 0037, ADR 0024, ADR 0010,
  `tasks/task-local-process-proporcional.json`, `AGENTS.md`,
  `docs/proceso-sdd.md`, `docs/agentes.md`, `docs/variantes-modelo.md` y
  `docs/calidad/plan-de-pruebas.md`.

## 2026-12-01 — Motor de lienzo raster del futuro editor v4 (`raster-spike`)

**Contexto.** El editor de mapas de producto es vectorial (MapLibre 6.19.0, Terra
Draw 1.40.0 y documento v3; ADR 0008 y 0034–0036). La épica #160 cambió el
objetivo a un lienzo raster de pintura cartográfica. Antes de comprometer el
documento v4, el spike #161 midió en Electron dos motores (Canvas 2D y WebGL2),
el documento determinista, el deshacer, la exportación, la memoria y los límites
con 2048×1152 y 4096×2304.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-062 | Motor y documento del editor raster | **WebGL2 nativo**, sin PixiJS: Canvas 2D da preview p95 de 42,3–48,9/122,0–125,4 ms y picos de 0,51–0,54/2,45–2,52 s; WebGL2 da preview de 17,8–18,3/18,9–21,0 ms, commit de 17,4–18,5 ms, paneo de 59,86–59,88 fps y 0 long tasks. El editor de mapas ya exige WebGL2 por MapLibre. **Documento determinista** con semilla por operación y `bbox` derivado en memoria; el raster por capa es caché y no se guardan píxeles como fuente. **JSON** de 571 kB/1,43 MB/1,69 MB a 2048 (≈580 kB/1,46/1,70 MB a 4096) para 2.000/5.000/10.000; el límite de 8 MiB es suficiente. **Deshacer** por replay de rectángulo sucio con índice espacial (p95 1,1–2,1 ms con 2.000 en las corridas del 02/12; 1,9–2,8 ms en la del 01/12); snapshot de región de 0,3–0,6 ms (1,1–1,35 ms antes) con presupuesto y replay completo de 7,7–8,0 ms (14–15 ms antes); se elige dirty-replay y el snapshot acotado queda como respaldo. **Etiquetas e iconos** en overlay DOM/SVG editable, rasterizados solo al exportar; SVG con `<text>` escapado. **Exportación** PNG 1x/2x/4x en memoria con tope de 40 MPx (4x a 2048 = 37,7 MPx y 0,92 s de mediana; a 4096 = 151 MPx y bloqueado) y SVG con WebP q=0,90 + texto vectorial (WebGL2: 3,80/11,85 MB; 2,46/9,62 s), sin temporales. **MVP:** 6 capas, 5.000 trazos y 10.000 sellos, 2048 px y documento ≤8 MiB; 4096 fuera por el pico de proceso de ≈4,1 GB y el coste, aunque WebGL2 sea viable en rendimiento (18,9–21,0 ms de preview y 59,86–59,88 fps), y 3072 sin medir. | El editor raster futuro tendrá motor propio y documento portable; el raster es caché y el deshacer no guarda snapshots completos. A 2048 el rendimiento es de 59,86–59,88 fps y 0 long tasks; 4096 y 3072 no se prometen. La memoria del motor es 60–78 MB a 2048 y 222–294 MB a 4096; el pico de ≈2,2–4,1 GB del benchmark es referencia del proceso, no presupuesto del motor. Se reutilizan CRUD, `maps`, JSON, autoguardado, versiones, papelera, búsqueda, transferencia, assets y exportación nativa; se sustituyen MapLibre/Terra Draw, proyección, cámara y herramientas. El producto v3 no cambia; la conversión v3→v4 necesitará su ADR. ADR 0038. |

- **Relación con D-057 y el ADR 0033:** D-062 no reabre ni supersede el spike
  vectorial; confirma que MapLibre/Terra Draw siguen siendo el motor de v3 y que
  el raster es una línea nueva.
- **Relación con D-058, D-059 y D-060 (ADR 0034, 0035 y 0036):** se conservan el
  CRUD, la tabla `maps`, el documento JSON, el autoguardado, las versiones, la
  papelera, la búsqueda, la transferencia, los assets y la exportación nativa. El
  límite de 8 MiB y la preservación de datos se mantienen; el documento v4 y la
  conversión v3→v4 quedan fuera de este spike.
- **Relación con D-028 y el ADR 0008:** el ADR 0008 sigue vigente para el editor
  vectorial. D-062 solo fija la dirección del futuro editor raster y no declara
  implementado el producto v4.
- **Relación con #160 y #161:** #160 es la épica que cambia el objetivo de
  producto; #161 es el spike que mide y decide. El prototipo vivió oculto por
  `#/internal/raster-spike`, no aparecía en rail, paleta, `lastView`, búsqueda ni
  manual, y **se retiró el 2026-12-03 en #168** al abrir v4.
- Referencias: ADR 0038, ADR 0033, ADR 0034, ADR 0035, ADR 0036, ADR 0008, #160,
  #161, `tasks/task-issue-161.json`, `docs/adr/0038-motor-lienzo-raster.md`,
  `docs/mapas/spike-raster.md` y `test-results/qa-161/` (ignorado por git). El
  código del prototipo (`src/renderer/raster-spike/`) y su contrato UI se
  retiraron en #168 y solo se conservan en el historial de git.

> **Nota de verificación (2026-12-02).** D-062 no cambia: WebGL2 nativo,
> documento determinista, dirty-replay, 2048 en el MVP, 4096 fuera y 3072 sin
> medir. La evidencia final regenerada por QA tras las correcciones UI da preview
> WebGL2 de 17,8/18,9 ms y commit de 18,5/18,1 ms; Canvas 2D 48,9/125,4 ms;
> paneo de 59,86/59,88 fps en WebGL2 y 59,83/58,15 fps en Canvas 2D, con 0 long
> tasks. Entre las dos corridas del 02/12, Canvas 2D 42,3–48,9/122,0–125,4 ms,
> WebGL2 17,8–18,3/18,9–21,0 ms y commit 17,4–18,5 ms. PNG 4x de 2048 en 0,92 s;
> SVG (WebGL2) 3,80/11,85 MB y 2,46/9,62 s. Proceso ≈2,2–4,1 GB de pico (motor
> de 60–78 MB a 2048 y 222–294 MB a 4096); WebGL2 a 4096 es viable en
> rendimiento, pero el pico y el coste lo dejan fuera del MVP. `layout.json`
> final: 11 filas, axe 0, 31/31 paradas de foco, `motion.loops=[]`, aside
> apilado a 1024. **QA: PASS (2026-12-02, 0 checks missing)**; E2E de
> `tests/e2e/raster-spike.spec.ts` 7/7; typecheck, lint, build, 1.316 unitarias,
> 450 de componentes y 299 de integración OK. El estado de error se cubre con prueba de
> componente y `layout.json.notCovered.error`; no se fuerza en E2E. El
> laboratorio se retiró el 2026-12-03 en **#168**.

## 2026-12-02 — Dominio del documento de mapa v4 (#171)

**Contexto.** El ADR 0038 (D-062) fijó el motor raster futuro, el documento
determinista como fuente de verdad y los límites del MVP, pero no la forma
concreta del documento v4 ni su validación. La épica #160 abre la fase v4 y
#171 la trocea: la primera rebanada cierra el **dominio puro** en
`src/shared/maps/` y la segunda conectará persistencia y compatibilidad. El
producto vigente sigue siendo el editor vectorial v3 (ADR 0034–0036) y los
mapas v3 no se tocan. El usuario aprobó el plan de `task-architect`
(`tasks/task-issue-171.json`) antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-063 | Documento de mapa v4 (dominio) | **`world-craft-map` v4** en un módulo puro y autocontenido (`document-v4.ts`, `deterministic.ts` y `geometry-v4.ts`), sin importar v3, el spike ni Electron. **Forma:** `{ format, version: 4, canvas, layers, operations }`; el nombre y el ID del mapa siguen en `maps`. **Canvas único 2048×1152** con `background` `#rrggbb` (por defecto `#fbfaf7`) y `metersPerPixel` finito > 0 a 6 decimales; 4096 y 3072 devuelven `MAP_DOCUMENT_V4_UNSUPPORTED_CANVAS`. **Seis capas canónicas** (cada ID exactamente una vez) en cualquier permutación para el orden Z; el orden canónico `terrain | water | relief | vegetation | routes | annotations` es el valor por defecto de un documento nuevo (enmienda 2026-12-03, #191), con `visible`, `locked` y `opacity` 0–1. **Operaciones planas** con `id` opaco, `layerId` y `seed` de 32 bits: `brush` en `terrain`/`water`, `stamp` `forest`→`vegetation` y `mountain`→`relief`, `path` en `routes` y `label` en `annotations`; cada tipo está cerrado a su capa. **Límites:** 6 capas, 5.000 trazos, 10.000 sellos, 20.000 operaciones, 4.096 puntos por operación, 8 MiB compactos, 240 caracteres de texto y 64 de ID; techo aparte de 64 MiB para el texto JSON de entrada. **Normalización** idempotente a 3 decimales (6 en rotación y escala), colores en minúsculas y texto plano normalizado que nunca se interpreta como HTML. **Errores estables** con `code` y `path?` (`MAP_DOCUMENT_V4_{INVALID, INVALID_JSON, TOO_LARGE, UNSUPPORTED_VERSION, UNSUPPORTED_CANVAS, TOO_MANY_OPERATIONS, TOO_MANY_STROKES, TOO_MANY_STAMPS}`) y preflight antes de Zod. **Determinismo:** Mulberry32 por operación, FNV-1a para semillas y `mapBrushDabs` con tope de 512 dabs; garantía solo en la misma build (trigonometría, tolerancia `1e-9`). **`bbox` derivado en memoria** con `geometry-v4.ts` y rechazado por el esquema estricto si se serializa. `readMapDocumentVersion` devuelve 1–4 o `null` y es el puente de la rebanada 2; el validador v4 no migra v3 y devuelve `INVALID` para versiones anteriores. **Sin migración SQL:** `0010_maps` y `user_version` 11 intactas. | El dominio v4 queda cerrado, portable y verificable sin servicio, IPC, SQL, UI, exportación, transferencia ni conversión. El `bbox` derivado y el PRNG compartido permiten replay, deshacer y exportación coherentes en la rebanada 2. El orden Z es editable sin cambiar la versión ni migrar: cualquier permutación de las seis IDs es válida y los documentos existentes siguen válidos. Desde #190 y #191 un mapa v4 se crea, abre, ajusta sus capas y escala, mide y guarda con autoguardado; **la pintura y la conversión v3→v4 siguen pendientes**. Hay dos contratos de documento conviviendo; el techo de 64 MiB parseado antes de medir el compacto es un MEDIUM aceptado que se mitiga en worker y con `stat` previo. Los mapas v3 no se reescriben ni se convierten y la conversión exigirá su propio ADR. Sin dependencias nuevas y coste 0 €/mes. ADR 0039. |

- **Relación con D-060 y el ADR 0036:** D-063 **no reescribe ni convierte** el
  documento v3 ni su estilo, etiquetas o fondo raster. v4 es otro formato
  (operaciones raster, no features GeoJSON) y convive con v3; `0010_maps`,
  `user_version` 11 y los mapas existentes quedan intactos.
- **Relación con D-062 y el ADR 0038:** D-063 **concreta** el documento
  determinista y los límites de 6 capas, 5.000 trazos, 10.000 sellos, 2048 px y
  8 MiB que fijó el spike. No cambia la decisión de motor (WebGL2 nativo) ni
  abre 4096 o 3072: 4096 sigue fuera del MVP por memoria y coste, y 3072 sin
  medir.
- **Relación con D-058 y el ADR 0034:** se mantiene el producto v3 y su
  persistencia; la rebanada 2 reutilizará `maps`, autoguardado, versiones,
  papelera, transferencia y exportación sin tocar la migración `0010_maps`.
- **Relación con D-024 y el ADR 0004:** el módulo es puro y no añade IPC, CSP,
  red ni acceso a `userData`; la única superficie es la validación de datos de
  usuario con Zod.
- Referencias: ADR 0039, ADR 0038, ADR 0036, ADR 0034, #171, #160, #161,
  `tasks/task-issue-171.json`, `docs/adr/0039-documento-mapa-v4.md`,
  `src/shared/maps/document-v4.ts`, `src/shared/maps/deterministic.ts`,
  `src/shared/maps/geometry-v4.ts`, `tests/unit/maps/` y
  `docs/arquitectura.md`.

> **Nota de alcance (2026-12-02).** La rebanada 1/2 está implementada y
> verificada; D-063 no cambia. **123 pruebas** unitarias de dominio en verde,
> typecheck, lint, build y 1.439 unitarias con `--maxWorkers=1`. **QA: PASS**
> tras corregir la escala infinita y separar el techo de entrada de 64 MiB del
> límite compacto de 8 MiB; **seguridad: PASS con 0 HIGH** (1 MEDIUM y 6 LOW
> aceptados). El manual y `CHANGELOG.md` son `no aplica` porque v4 no es visible
> ni portable; `docs/persistencia.md` y `docs/formato-de-exportacion.md` no
> cambian porque todavía no hay datos ni archivos v4 que guardar o exportar. La
> persistencia, la compatibilidad, la conversión v3→v4 y el editor raster de
> producto quedan pendientes de la rebanada 2 y de sus ADR.

## 2026-12-02 — Persistencia del documento de mapa v4 (#182)

**Contexto.** El ADR 0039 (D-063) cerró el dominio puro del documento v4 y la
rebanada 2A (#181) conectó contratos, preload y validación IPC, pero el servicio
seguía escribiendo solo v3 y rechazaba v4 con `INVALID_INPUT`. La rebanada 2B
conecta persistencia y compatibilidad sin migración SQL, transferencia, UI
visible, editor raster ni conversión v3→v4. El producto v3 sigue siendo el
editor de la aplicación y sus mapas no se reescriben. El usuario aprobó el plan
de `task-architect` (`tasks/task-issue-182.json`) antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-064 | Persistencia del documento de mapa v4 (2B) | **Lectura v1–v4** con `parseAnyMapDocumentJson`: v1/v2/v3 con el validador v3 (migran a v3) y v4 sin migrar; la lectura no reescribe la fila. **Creación:** `documentVersion` 3 o 4 con **3 por defecto**; v4 nace con `createEmptyMapDocumentV4()` (2048×1152, seis capas, `layerCount` 6), estilo v3 por defecto inerte y `bounds: null`; `duplicate` conserva la versión. **Guardado con bloqueo:** orden conflicto → versión → validación → bounds → escritura; versión efectiva **3 para v1/v2/v3 y 4 para v4**; si la entrante 3/4 difiere, `MAP_DOCUMENT_VERSION_MISMATCH` → `INVALID_INPUT` **sin consumir revisión ni tocar la fila**; un v1/v2 se puede guardar como v3 y un JSON ilegible no se sobrescribe. **Formato:** v4 en **JSON compacto** (8 MiB medidos así) y v3 legible; la lectura acepta ambas formas. **Recuento:** `feature_count` cuenta operaciones en v4 y features en v3. **Estilo y bounds:** el estilo v3 se persiste inerte en v4; `bounds` debe ser `null` y uno no nulo se rechaza con `MAP_BOUNDS_INVALID`. **Duplicado v4:** `remapMapDocumentV4` reasigna solo IDs de operaciones (conserva canvas, capas, orden, seed, colores, texto, halo y puntos), no muta el origen y se revalida con `validateAnyMapDocument` antes de insertar, incluido el compacto de 8 MiB; un fallo no crea fila. **Preflight IPC v4 antes de Zod:** 20.000 operaciones, 5.000 trazos, 10.000 sellos, 4.096 puntos por operación y 599.186 puntos totales (`floor(8 MiB / 14)`), en O(operaciones); mitiga el MEDIUM de 2A. **Sin migración SQL:** `0010_maps` y `user_version` 11 intactas; la transferencia sigue en v3 hasta 2C; sin exportación, editor raster ni conversión v3→v4. | v4 se persiste en `maps` sin cambiar el esquema ni los mapas v3; el bloqueo de versión evita sobrescrituras cruzadas y el rechazo no consume revisión. El duplicado no puede insertar una fila ilegible por tamaño y el preflight cierra el MEDIUM de 2A. v4 **no es una función de producto**: no se edita, exporta, transfiere ni convierte, y el estilo v3 queda inerte hasta que exista un estilo v4. Quedan 4 LOW aceptados (doble `JSON.parse`, lectura de hasta 64 MiB crudos y límites del preflight) y la creación v4 por IPC no se ofrece en la UI. Sin dependencias nuevas y coste 0 €/mes. ADR 0040. |

- **Relación con D-063 y el ADR 0039:** D-064 **aplica** el dominio y los
  límites de v4 sin cambiar su forma; añade la persistencia, el bloqueo de
  versión, el duplicado con remapeo y el preflight, y no supersede la decisión
  del documento.
- **Relación con D-060 y el ADR 0036:** el documento y el estilo v3 no cambian;
  los mapas v3 no se reescriben, `0010_maps` y `user_version` 11 siguen intactas
  y la transferencia v3 conserva sus límites. El estilo v3 se guarda inerte en
  v4 a la espera de un contrato propio.
- **Relación con D-062 y el ADR 0038:** se mantienen el motor raster y el
  documento determinista; 2B no abre el editor, no mide de nuevo y no cambia
  4096 ni 3072. El `bbox` sigue derivado y no se serializa.
- **Relación con D-024 y el ADR 0004:** el canal `maps:save` gana un preflight
  antes de Zod, pero mantiene la allowlist, el remitente comprobado y el
  resultado tipado; el renderer no recibe rutas ni SQL y el preload no importa
  Zod.
- Referencias: ADR 0040, ADR 0039, ADR 0038, ADR 0036, ADR 0004, #171, #181,
  #182, #160, `tasks/task-issue-182.json`,
  `docs/adr/0040-persistencia-documento-mapa-v4.md`,
  `src/main/maps/service.ts`, `src/main/maps/validation.ts`,
  `src/shared/maps/remap-v4.ts`, `tests/integration/maps/service.test.ts` y
  `docs/persistencia.md`.

> **Nota de alcance (2026-12-02).** La rebanada 2B está implementada y
> verificada; D-064 no cambia. Lectura v1–v4, creación v4 con seis capas,
> guardado compacto con `featureCount` por operaciones, mismatch sin consumir
> revisión, duplicado v4 con IDs nuevos y preflight IPC demostrados. **QA:
> PASS**; **seguridad: PASS con 0 HIGH**, 1 MEDIUM y 1 LOW corregidos y 4 LOW
> aceptados. El manual y `CHANGELOG.md` son `no aplica` porque la persistencia
> v4 no es visible. Siguen pendientes la transferencia y la exportación v4
> (2C), el autoguardado y el editor raster, y la conversión v3→v4.

## 2026-12-02 — Exportación y paquete de mundo v4 (2C-a, #185)

**Contexto.** El ADR 0040 (D-064) conectó la persistencia v4, pero la
transferencia y la exportación seguían escribiendo solo v3: un mapa v4 creado
por IPC o servicio no podía viajar en el paquete de mundo. La rebanada 2C de
#171 se trocea en 2C-a (formato y exportación) y 2C-b (importación y plan). El
producto vigente sigue siendo el editor vectorial v3, no hay UI que cree mapas
v4 y los paquetes v1/v2/v3 deben seguir funcionando. El usuario aprobó el plan
de `task-architect` (`tasks/task-issue-185.json`) antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-065 | Exportación y paquete de mundo v4 (2C-a) | **Formato máximo 4 y lectura 1–4:** `TRANSFER_FORMAT_VERSION = 4`, con `_V3 = 3` y `_V4 = 4`; `assertSupportedTransferFormat` rechaza **5 o más** con `TRANSFER_FORMAT_UNSUPPORTED`. **Versión condicional decidida por el dataset:** un solo recorrido de los mapas con `parseAnyMapDocumentJson` y `countMapDocumentElements`; el paquete es **4 si al menos un mapa lleva documento v4** y **3 si todos son v3**; el servicio consume esa versión. **Manifiesto 1–4** y `createManifest` escribe la versión calculada; `verifyWorldAgainstManifest` exige manifiesto 1/2 → mundo 3, 3↔3 y 4↔4; `schemaVersion` sigue **11**. **`world.json` v4 con documentos v3/v4** mediante `worldV4TransferSchema` separado; `worldV3TransferSchema` sigue admitiendo solo v3 (invariante v3 ⇒ documentos v3; v4 ⇒ v3/v4); `mapV4Schema` exige `bounds: null` cuando el documento es v4 y conserva los de un v3. **Exportación:** v3 legible y v4 **compacto**, `featureCount` por **operaciones** en v4 y features en v3, cada documento ≤ **8 MiB** compactos, `world.json` ≤ **256 MiB** comprobado antes del writer y sin `.zip`/`.partial` si falla; se conservan documento, assets, miniatura, estilo v3 inerte y bounds. **Importación v4 rechazada** en 2C-a con `TRANSFER_FORMAT_UNSUPPORTED` tras validar manifiesto y checksums y antes de extraer; v1/v2/v3 se siguen importando. **Sin migración SQL**, UI, editor raster, conversión v3→v4 ni dependencias nuevas. | Los mapas v4 ya se exportan sin perder canvas, capas, operaciones, semillas ni anotaciones, y los mundos v3 se exportan exactamente como antes. La versión condicional mantiene la compatibilidad con paquetes v1/v2/v3 y no rompe a lectores anteriores con paquetes sin v4. La coherencia manifiesto↔mundo y los checksums evitan paquetes incoherentes y el rechazo temprano de importación no escribe staging ni assets. **La importación v4 no está disponible hasta 2C-b**: un paquete v4 exportado no se puede importar todavía y un build anterior no lo lee. v4 sigue sin ser una función de producto (no se edita ni se convierte) y no hay migración SQL: `0010_maps` y `user_version` 11 intactas. Sin dependencias nuevas y coste 0 €/mes. ADR 0041. |

- **Relación con D-064 y el ADR 0040:** D-065 **aplica** la persistencia v4 y
  exporta los documentos que D-064 lee, crea, guarda y duplica; mantiene el
  estilo v3 inerte y `bounds: null` que fijó 2B y no cambia el contrato del
  documento. La importación v4 queda para 2C-b.
- **Relación con D-063 y el ADR 0039:** el formato de paquete reutiliza el
  documento v4, sus límites de 8 MiB y sus errores sin redefinir la forma ni la
  normalización. Los documentos v3 que viajan en un paquete v4 conservan su
  validador y sus límites.
- **Relación con D-058 y el ADR 0034:** el formato de mundo v3 y sus garantías
  no se relajan; v1/v2 se normalizan a v3 y solo un paquete v4 puede contener
  documentos v4. La exportación y la importación de v1/v2/v3 siguen igual.
- **Relación con D-024 y el ADR 0004:** no hay canales IPC, CSP ni renderer
  nuevos; el ZIP conserva la allowlist, los checksums SHA-256 y los límites. El
  rechazo de importación v4 ocurre después de verificar y antes de escribir.
- Referencias: ADR 0041, ADR 0040, ADR 0039, ADR 0034, #171, #182, #185, #160,
  `tasks/task-issue-185.json`,
  `docs/adr/0041-exportacion-paquete-mundo-v4.md`,
  `src/shared/contracts/transfer.ts`, `src/main/transfer/format/`,
  `src/main/transfer/export/`, `src/main/transfer/import/staging.ts`,
  `tests/unit/transfer/` y `tests/integration/transfer/`.

> **Nota de alcance (2026-12-02).** La rebanada 2C-a está implementada y
> verificada; D-065 no cambia. Formato 1–4 con escritura condicional 3/4,
> mundo v4 con documentos v3/v4, exportación compacta con `featureCount` por
> operaciones, límites 8 MiB/256 MiB sin paquete parcial, rechazo temprano de
> importación v4 y coherencia manifiesto↔mundo demostrados. **QA: PASS** (122
> unitarias de transferencia y 70 de integración; typecheck, lint y build OK);
> **seguridad: PASS con 0 HIGH y 0 MEDIUM**, 1 LOW aceptado. El manual y
> `CHANGELOG.md` son `no aplica` porque la UI todavía no crea mapas v4. Siguen
> pendientes la importación v4 (2C-b), el autoguardado y el editor raster, y la
> conversión v3→v4.

## 2026-12-02 — Importación del paquete de mundo v4 (2C-b, #187)

**Contexto.** El ADR 0041 (D-065) cerró la exportación v4, pero dejó la
importación rechazada con `TRANSFER_FORMAT_UNSUPPORTED` tras los checksums y
antes de extraer. Un paquete v4 exportado por World Craft no se podía volver a
importar. La rebanada 2C-b de #171 completa staging, plan, remapeo y
preservación, mantiene v1/v2/v3 y no cambia el producto v3. El usuario aprobó el
plan de `task-architect` (`tasks/task-issue-187.json`) antes de implementar.

| ID | Tema | Decisión | Consecuencias principales |
|---|---|---|---|
| D-066 | Importación del paquete de mundo v4 (2C-b) | **Staging v4:** se eliminan los dos guards de `staging.ts` y `StagedImport.world` pasa a la unión **`WorldTransfer`** (v3 o v4); se conservan esquema, `schemaVersion`, checksums, límites, allowlist y coherencia manifiesto↔mundo. Un manifiesto 3 con mundo 4 se rechaza con `TRANSFER_MANIFEST_INVALID`; v1/v2/v3 se importan igual. **Plan v1–v4:** `planMapDocumentSchema` usa `parseAnyMapDocument` y traduce los errores de tamaño a `TRANSFER_LIMIT_EXCEEDED`; el documento del plan es **`AnyMapDocument`** y desaparece el cast. **Coherencias v4:** `bounds` debe ser `null` y `featureCount` se recalcula con `countMapDocumentElements` (operaciones en v4 y features en v3); se retira el segundo parseo del documento. **Remapeo:** v4 usa `remapMapDocumentV4` (solo IDs de operaciones, sin mutar el origen) y v3 usa `remapMapDocument`; una `validateAnyMapDocument` final valida el resultado antes de insertar. **Plan compacto:** si hay algún v4, `plan.json` se escribe compacto para que el límite de **512 MiB** mida la misma forma; sin v4 sigue legible. **Importación transaccional:** staging aislado, una transacción, mapas después de sus miniaturas y renombrado antes del commit; un fallo no deja mundo, staging ni assets parciales. **Visible:** un paquete v4 se importa como mundo nuevo y conserva documento, canvas, seis capas, operaciones, semillas, anotaciones, estilo, `bounds: null`, miniatura y assets; el mapa v4 aparece en la lista pero **no se puede editar** hasta el editor raster y cae en el estado `invalid`; v3 no se convierte y no hay pérdida de datos. **Sin migración SQL**, UI nueva, editor raster, conversión ni dependencias. | Importar un paquete v4 deja de estar rechazado y el circuito de 2C queda cerrado sin tocar `0010_maps` ni `user_version` 11. Los paquetes v1/v2/v3 siguen importándose igual y los mapas v3 no se reescriben. El mapa v4 importado es visible y exportable, pero **no editable** hasta el editor raster: es una limitación visible que el manual y el changelog explican. El plan compacto y el remapeo sin mutación preservan el contenido y evitan medir dos formas del documento. Quedan 3 LOW aceptados (fixtures sintéticos, memoria del preflight y escritura no atómica del plan); un build anterior a 2C-b no importa v4. Sin dependencias nuevas y coste 0 €/mes. ADR 0042. |

- **Relación con D-065 y el ADR 0041:** D-066 **elimina el rechazo temporal** de
  la importación v4 que fijó 2C-a y **aplica** el formato condicional, los
  documentos v3/v4, `bounds: null` y los límites de 8 MiB/256 MiB. No cambia la
  exportación, el manifiesto 1–4 ni la coherencia 3↔3 y 4↔4.
- **Relación con D-064 y el ADR 0040:** el plan importa el documento v4 con la
  misma forma que la persistencia lee, crea, guarda y duplica; el estilo v3
  inerte se conserva y `bounds` sigue siendo `null`. La importación reutiliza
  `remapMapDocumentV4` y vuelve a validar antes de insertar.
- **Relación con D-063 y el ADR 0039:** se conservan canvas, seis capas,
  operaciones, semillas, anotaciones, límites y errores del dominio v4; el mapa
  importado no se convierte ni se normaliza a v3.
- **Relación con D-058, D-059 y D-060:** el producto v3 y su transferencia no se
  relajan; v1/v2 se normalizan a v3 y un mapa v3 dentro de un paquete v4 se abre
  y edita como siempre. Los paquetes v1/v2/v3 anteriores se siguen leyendo.
- **Relación con D-024 y el ADR 0004:** no hay canales IPC, CSP ni renderer
  nuevos; la importación conserva el remitente comprobado, la allowlist, los
  checksums, la transacción y la limpieza.
- Referencias: ADR 0042, ADR 0041, ADR 0040, ADR 0039, #171, #185, #187, #160,
  `tasks/task-issue-187.json`,
  `docs/adr/0042-importacion-paquete-mundo-v4.md`,
  `src/main/transfer/import/staging.ts`, `src/main/transfer/import/plan.ts`,
  `tests/unit/transfer/plan.test.ts` y
  `tests/integration/transfer/import.test.ts`.

> **Nota de verificación (2026-12-02).** D-066 queda **implementada y
> verificada**; no se reescribe la decisión. El staging acepta v4 y conserva
> checksums, límites, allowlist y coherencia; el plan acepta v1–v4 con
> `AnyMapDocument`, exige `bounds: null` en v4, cuenta operaciones y remapea sin
> mutar el origen; el plan se escribe compacto con v4 y respeta 512 MiB. Un
> paquete v4 exportado por 2C-a se importa como mundo nuevo con documento,
> canvas, capas, operaciones, semillas, anotación, estilo, `bounds: null`,
> miniatura y assets, sin restos si falla; los mapas v4 quedan no editables y v3
> no se convierte. **QA: PASS** (126 unitarias de transferencia y 72 de
> integración; typecheck, lint y build OK); **seguridad: PASS con 0 HIGH y 0
> MEDIUM**, 3 LOW aceptados. `0010_maps` y `user_version` 11 intactas; sin UI,
> editor raster ni dependencias. Manual §4.6 y `CHANGELOG.md` actualizados porque
> la importación v4 es visible.
