# Registro de decisiones de arquitectura (ADR)

> **Estado:** serie vigente desde el 18/11/2026 para la aplicación de escritorio.
> **Ámbito:** decisiones arquitectónicas y de producto con consecuencias
> técnicas. El histórico de la etapa web se conserva en git y no se mantiene.

## 1. Qué es un ADR

Un ADR documenta una decisión importante: el contexto, la decisión, las
alternativas, las consecuencias y los riesgos. Un ADR aceptado **no se edita**
para cambiar la decisión: se crea otro que lo supersede. La plantilla está en
[`0000-template.md`](0000-template.md).

## 2. Índice

| ADR | Tema | Estado | Registro |
|---|---|---|---|
| [0001](0001-electron-vite-react-typescript.md) | Electron + Vite + React + TypeScript | Aceptado | D-020, D-033 |
| [0002](0002-sqlite-better-sqlite3-drizzle-fts5.md) | SQLite + better-sqlite3 + Drizzle + FTS5 | Aceptado | D-021 |
| [0003](0003-nsis-installer-electron-updater-data-preservation.md) | Instalador NSIS, electron-updater y preservación | Aceptado | D-023, D-031 |
| [0004](0004-electron-security-typed-ipc.md) | Seguridad Electron e IPC tipado | Aceptado | D-024, D-025 |
| [0005](0005-local-assets-custom-protocol.md) | Assets locales y protocolo `wc-asset://` | Aceptado | D-022; consumido por D-055 |
| [0006](0006-two-themes-desktop-design-system.md) | Dos temas y sistema de diseño de escritorio | Aceptado | D-026; revisado en D-048/0025 y D-050/0027 |
| [0007](0007-tiptap-editor-exporters.md) | Editor Tiptap y exportadores | Aceptado | D-027 |
| [0008](0008-maplibre-terra-draw-react-flow-elk.md) | MapLibre/Terra Draw y React Flow/ELK | Aceptado | D-028 |
| [0009](0009-centralized-i18n.md) | Internacionalización centralizada | Aceptado | D-029 |
| [0010](0010-testing-strategy.md) | Estrategia de pruebas | Aceptado | D-030 |
| [0011](0011-single-user-local-model.md) | Modelo local de un solo usuario | Aceptado | D-025 |
| [0012](0012-backup-restore-recovery.md) | Copias, restauración y recuperación | Aceptado | D-031 |
| [0013](0013-ci-releases.md) | CI, releases y distribución | Aceptado | D-032 |
| [0014](0014-repository-structure-tooling.md) | Estructura del repositorio y tooling | Aceptado | D-033, D-038 |
| [0015](0015-optional-code-signing-smartscreen.md) | Firma de código opcional y SmartScreen | Aceptado | D-034 |
| [0016](0016-sqlite-migrations-safe-mode.md) | SQLite, migraciones propias y modo seguro | Aceptado | D-040 |
| [0017](0017-assets-service-sharp-orphan-purge.md) | Servicio de assets locales, sharp, miniatura y purga recuperable (#66) | Aceptado | D-022 |
| [0018](0018-nsis-packaging-and-update-service.md) | Empaquetado NSIS, actualizador manual y preservación (#68) | Aceptado | D-041 |
| [0019](0019-worlds-crud-mvp.md) | Mundos del MVP: CRUD, actividad y borrado lógico (#72) | Aceptado | D-042; completado en D-055 |
| [0020](0020-entity-types-custom-fields.md) | Tipos de entidad del sistema y campos personalizados (#73) | Aceptado | D-043 |
| [0021](0021-entities-crud-gallery-tags-editor.md) | Fichas: modelo, galería, etiquetas y editor enriquecido (#74) | Aceptado | D-044 |
| [0022](0022-relations-backlinks-graph-api.md) | Relaciones tipadas, etiquetas inversas y API del grafo (#75) | Aceptado | D-045 |
| [0023](0023-global-search-fts5-command-palette.md) | Búsqueda global FTS5 y paleta de comandos (#76) | Aceptado | D-046 |
| [0024](0024-obligatory-specialized-subagents.md) | Invocación obligatoria de los subagentes especializados | Aceptado | D-047; revisado en parte por D-061/0037 |
| [0025](0025-visual-direction-v2.md) | Dirección visual v2 y sistema «estudio moderno» (#124) | Aceptado | D-048; nota de D-050/0027 |
| [0026](0026-minimal-editor-mentions.md) | Editor mínimo, menú Formato y menciones `@` / `[[ ]]` (#131) | Aceptado | D-049 |
| [0027](0027-ui-preferences-persistence.md) | Preferencias de interfaz persistentes: claves `ui.*`, tres canales y arranque sin parpadeo (#132) | Aceptado | D-050; ampliado en D-053/0030 |
| [0028](0028-trash-versions-and-pre-purge-backup.md) | Papelera, versiones de contenido y copia previa a la purga (#77) | Aceptado | D-051 |
| [0029](0029-world-export-import.md) | Exportación e importación de mundos en ZIP v1 (#78) | Aceptado | D-052; consumido por D-053/0030 |
| [0030](0030-settings-data-and-full-deletion.md) | Ajustes, datos, biblioteca total y borrado con copia previa (#79) | Aceptado | D-053 |
| [0031](0031-descripcion-enriquecida-del-mundo-y-formato-v2.md) | Descripción enriquecida del mundo y formato portable v2 (#114) | Aceptado | D-054 |
| [0032](0032-assets-world-fk-quarantine.md) | Integridad de assets: FK a mundos, cuarentena y purga sin huérfanos (#116) | Aceptado | D-056; complementa 0016, 0017 y 0028 |
| [0033](0033-spike-mapas-m2-01.md) | Spike de mapas M2-01: GO con límites para MapLibre y Terra Draw (#80) | Aceptado | D-057; valida 0008 sin supersederlo |
| [0034](0034-editor-mapas-m2-02.md) | Editor de mapas M2-02: alcance por fases A/B/C, documento v1 y persistencia (#81) | Aceptado | D-058; desarrolla 0008 y 0033 sin supersederlos |
| [0035](0035-documento-estilo-mapa-v2.md) | Documento y estilo de mapa v2: bloqueo y estilo por capa (#154) | Aceptado | D-059; evoluciona 0034 sin supersederlo |
| [0036](0036-documento-estilo-mapa-v3-etiquetas-raster.md) | Documento y estilo de mapa v3: etiquetas y fondo raster (#155) | Aceptado | D-060; evoluciona 0034 y 0035 sin supersederlos |
| [0037](0037-proceso-proporcional-al-riesgo.md) | Proceso proporcional al riesgo y presupuesto de artefactos | Aceptado | D-061; revisa los puntos 2 y 3 del 0024 |
| [0038](0038-motor-lienzo-raster.md) | Motor de lienzo raster: WebGL2 nativo, documento determinista y límites del MVP (#161) | Aceptado | D-062; desarrolla la dirección de #160 sin superseder 0008, 0033, 0034, 0035 ni 0036 |
| [0039](0039-documento-mapa-v4.md) | Documento de mapa v4: canvas, capas y operaciones deterministas (#171; enmendado 2026-12-03, #191) | Aceptado | D-063; concreta 0038 y no supersede 0036 |
| [0040](0040-persistencia-documento-mapa-v4.md) | Persistencia del documento de mapa v4: lectura, guardado y duplicado (#182) | Aceptado | D-064; aplica 0039 sin supersederlo |
| [0041](0041-exportacion-paquete-mundo-v4.md) | Exportación y paquete de mundo v4: formato condicional y rechazo de importación (#185) | Aceptado | D-065; aplica 0040 y 0039 sin supersederlos |
| [0042](0042-importacion-paquete-mundo-v4.md) | Importación del paquete de mundo v4: staging, plan y mapa no editable (#187) | Aceptado | D-066; aplica 0041 y 0040 sin supersederlos |

## 3. Relación con otros documentos

- [`AGENTS.md`](../../AGENTS.md): reglas obligatorias.
- [`docs/proceso-sdd.md`](../proceso-sdd.md): proceso y puertas.
- [`docs/plan-desarrollo.md`](../plan-desarrollo.md): alcance y decisiones de
  producto.
- [`docs/registro-decisiones.md`](../registro-decisiones.md): histórico
  append-only.
- [`docs/arquitectura.md`](../arquitectura.md): implementación de las
  decisiones.

## 4. Cómo crear un ADR

1. Copia `0000-template.md` como `NNNN-slug-en-kebab-case.md` con el siguiente
   número libre.
2. Completa todas las secciones; no inventes cifras.
3. Añade la fila al índice de la sección 2.
4. Enlaza el ADR desde el plan, la arquitectura o el registro si aplica.
5. Si supersede a otro, actualiza el estado del anterior y enlaza el nuevo.
6. Verifica que los enlaces locales resuelven y que el ADR está en español.

## 5. Convenciones

- Un ADR por decisión coherente.
- Estados: `propuesto`, `aceptado`, `supersedido por ADR NNNN`.
- Fecha de decisión y fecha del documento.
- Al menos una alternativa real y el motivo del descarte.
- Impacto en ventana, temas, accesibilidad, seguridad, datos y coste.
- Riesgos de free tier: si no aplica, se explica.
- Sin secretos, datos personales ni cifras sin fuente.

## 6. Historial

| Fecha | Cambio |
|---|---|
| 2026-11-18 | Serie de escritorio 0001–0015; se retiran los ADRs web 0001–0020. |
| 2026-11-18 | Se añade el ADR 0016 (persistencia local, migraciones y modo seguro, #64). |
| 2026-11-19 | Se añade el ADR 0017 (servicio de assets locales, sharp y purga recuperable, #66). |
| 2026-11-19 | Se anota la implementación de M0-07 (#67) en los ADR 0012 y 0016: manifiesto v2, copias automáticas, retención 7/4/12/5 y restauración desde modo seguro. |
| 2026-11-20 | Se añade el ADR 0018 (empaquetado NSIS, actualizador manual y preservación, #68) y se anota su implementación en los ADR 0003, 0013, 0015 y 0016. |
| 2026-11-20 | Se añade el ADR 0019 (mundos del MVP: CRUD, actividad y borrado lógico, #72). |
| 2026-11-20 | Se añade el ADR 0020 (tipos de entidad del sistema y campos personalizados, #73). |
| 2026-11-20 | Se añade el ADR 0021 (fichas, galería, etiquetas y editor enriquecido, #74). |
| 2026-11-20 | Se añade el ADR 0022 (relaciones tipadas, etiquetas inversas y API del grafo, #75). |
| 2026-11-20 | Se añade el ADR 0023 (búsqueda global FTS5 y paleta de comandos, #76). |
| 2026-11-21 | Se añade el ADR 0024 (invocación obligatoria de los subagentes especializados, tarea local `subagent-routing`). |
| 2026-11-21 | Se añade el ADR 0025 (dirección visual v2, #124) y se anota que revisa la estética del ADR 0006 sin supersederlo. |
| 2026-11-23 | Se añade el ADR 0026 (editor mínimo, menú Formato y menciones `@` / `[[ ]]`, #131). |
| 2026-11-24 | Se añade el ADR 0027 (preferencias de interfaz persistentes, #132) y se anota que revisa el arranque del tema en los ADR 0006 y 0025 sin supersederlos. |
| 2026-11-24 | Se añade el ADR 0028 (papelera, versiones de contenido y copia previa a la purga, #77), con la decisión D-051, y se anota la convivencia de `pre-purge` con el manifiesto v2 del ADR 0012. |
| 2026-11-25 | Se añade el ADR 0029 (exportación e importación de mundos en ZIP v1, #78), con la decisión D-052, y se enlaza el formato en [`formato-de-exportacion.md`](../formato-de-exportacion.md). |
| 2026-11-26 | Se añade el ADR 0030 (Ajustes, datos, biblioteca total y borrado con copia previa, #79), con la decisión D-053, y se anota que consume la API de preferencias del ADR 0027 y la exportación de mundo del ADR 0029 sin supersederlas. |
| 2026-11-26 | Se añade el ADR 0031 (descripción enriquecida del mundo y formato portable v2, #114), con la decisión D-054, y se anota que evoluciona el formato de mundo del ADR 0029 a `formatVersion 2` con lectura de v1 sin supersederlo. |
| 2026-11-27 | Se registra D-055 (portada del mundo: selector compartido con la ficha, guardado por contexto y retención de la imagen anterior, #115) y se anota que consume los ADR 0005 y 0019 sin supersederlos. No se crea un ADR nuevo. |
| 2026-11-27 | Se añade el ADR 0032 (integridad de assets: FK a mundos, cuarentena y purga sin huérfanos, #116), con la decisión D-056. Complementa los ADR 0016 (runner con FKs desactivadas y `foreign_key_check`), 0017 (FK y cuarentena), 0028 (purga con cuarentena), 0029/0031 (`schemaVersion` 10 y formato v2) y 0030 (recuento y aviso de cuarentena) sin supersederlos. |
| 2026-11-28 | Se añade el ADR 0033 (spike de mapas M2-01: GO con límites para MapLibre y Terra Draw, #80), con la decisión D-057. **Valida** el ADR 0008 sin supersederlo y traslada a M2-02 los límites de SVG v1, `Multi*`/agujeros, ratón, 2.000 features y la excepción de antigüedad de `maplibre-gl@6.20.0`. |
| 2026-11-28 | Se añade el ADR 0034 (editor de mapas M2-02: alcance por fases A/B/C, documento v1, persistencia y transferencia v3, #81/#153/#154/#155), con la decisión D-058. **Desarrolla** los ADR 0008 y 0033 sin supersederlos. La fase A está implementada en #153 (migración `0010_maps`, CRUD, visor de solo lectura y transferencia v3); la fase B en #154 y la fase C en #155. |
| 2026-11-29 | Se añade el ADR 0035 (documento y estilo de mapa v2: bloqueo y estilo por capa, #154), con la decisión D-059. **Evoluciona** el documento y el estilo v1 del ADR 0034 sin supersederlo: migración de lectura v1→v2, sin migración SQL y con `0010_maps` intacta. La fase B está implementada en la rama `feat/issue-154-map-editor`; su E2E está en verde, **QA da PASS** y **seguridad da PASS con 0 HIGH**. Solo queda la publicación local. |
| 2026-11-30 | Se añade el ADR 0036 (documento y estilo de mapa v3: etiquetas y fondo raster, #155), con la decisión D-060. **Evoluciona** el documento y el estilo v2 del ADR 0035 y el alcance por fases del ADR 0034 sin supersederlos: etiqueta opcional por feature, fondo raster local en el estilo, migración de lectura v1/v2→v3 sin migración SQL (`0010_maps` intacta), etiquetas por layout y SVG sin glifos remotos, política `Multi*`/agujeros, medición de 2.000 y exportación a extensión completa. El ADR fija el contrato de F0 y **no declara implementada #155**: se actualizará con evidencia al cerrar la sub-issue. Se anota la nota de seguimiento en los ADR 0034 y 0035. |
| 2026-11-30 | Se verifica #155 y se añade al ADR 0036 su nota de verificación, sin reescribir la decisión: documento/estilo v3, 12 canales `maps:*`, fondo con `canvas` y fallback `image` sin cambio de CSP, SVG/PNG cartográficos, transferencia v3 con remapeo y 2.000 medidos (p95 16,8–16,9 ms, 60,2–60,6 fps y 0 long tasks). **QA: PASS** y **seguridad: PASS con 0 HIGH**; la garantía se mantiene en 2.000. |
| 2026-12-01 | Se añade el ADR 0037 (proceso proporcional al riesgo y presupuesto de artefactos), con la decisión D-061. Revisa los puntos 2 y 3 del ADR 0024 y mantiene la implementación delegada, la QA obligatoria y el registro en `agents`; añade puertas por disparador, presupuesto de plan/notas, E2E afectado por issue y completo por lote, y troceo de issues. |
| 2026-12-01 | Se añade el ADR 0038 (motor de lienzo raster: WebGL2 nativo, documento determinista y límites del MVP, #161), con la decisión D-062. Fija WebGL2 nativo sin PixiJS, las operaciones deterministas como fuente de verdad, el deshacer por rectángulo sucio, el overlay de etiquetas y la exportación PNG/SVG en memoria; declara 6 capas, 5.000 trazos, 10.000 sellos, 2048 px y 8 MiB, deja 4096 fuera del MVP y 3072 sin medir. No supersede los ADR 0008, 0033, 0034, 0035 ni 0036; el producto v3 sigue en MapLibre/Terra Draw hasta la conversión v4. |
| 2026-12-02 | Se actualiza el ADR 0038 con la evidencia final de QA de #161 tras las correcciones UI: preview WebGL2 17,8–18,3/18,9–21,0 ms, commit 17,4–18,5 ms, paneo 59,86–59,88 fps, SVG 2,46/9,62 s, proceso ≈2,2–4,1 GB, layout de 11 filas, QA PASS, 1.316 unitarias, 450 de componentes y 299 de integración. La decisión no cambia: 4096 sigue fuera del MVP por memoria y coste, aunque WebGL2 sea viable en rendimiento; 3072 sin medir. Retirada abierta como #168. |
| 2026-12-02 | Se añade el ADR 0039 (documento de mapa v4: canvas, capas y operaciones deterministas, #171, rebanada 1/2), con la decisión D-063. Fija `world-craft-map` v4 en un módulo puro compartido: canvas único 2048×1152, seis capas canónicas, operaciones `brush`/`stamp`/`path`/`label`, límites de 6 capas, 5.000 trazos, 10.000 sellos, 20.000 operaciones, 4.096 puntos por operación y 8 MiB compactos, errores estables, PRNG Mulberry32, `bbox` derivado y `readMapDocumentVersion` como puente. **No implementa** persistencia, IPC, UI, exportación, transferencia ni conversión v3→v4; `0010_maps` y `user_version` 11 intactas y los mapas v3 no se reescriben. Concreta el ADR 0038 sin supersederlo. |
| 2026-12-02 | Se añade el ADR 0040 (persistencia del documento de mapa v4: lectura v1–v4, creación v3/v4, bloqueo de versión, JSON compacto, `featureCount` por elementos, duplicado con remapeo y preflight IPC, #182, rebanada 2B de #171), con la decisión D-064. **Aplica** el ADR 0039 sin supersederlo; `0010_maps` y `user_version` 11 siguen intactas, la transferencia v4 es 2C y no hay exportación, editor raster ni conversión v3→v4. Se anota la nota de verificación 2B en el ADR 0039. |
| 2026-12-02 | Se añade el ADR 0041 (exportación y paquete de mundo v4: formato condicional 3/4, manifiesto 1–4, mundo v4 con documentos v3/v4, exportación compacta, límites 8 MiB/256 MiB y rechazo temprano de importación, #185, rebanada 2C-a de #171), con la decisión D-065. **Aplica** los ADR 0040 y 0039 sin supersederlos; `0010_maps` y `user_version` 11 siguen intactas, la importación v4 queda para 2C-b y no hay editor raster ni conversión v3→v4. Se anota la nota de verificación 2C-a en el ADR 0040. |
| 2026-12-02 | Se añade el ADR 0042 (importación del paquete de mundo v4: staging con `WorldTransfer`, plan v1–v4, `bounds: null`, recuento por elementos, remapeo de operaciones sin mutación, plan compacto y mapa v4 visible pero no editable, #187, rebanada 2C-b de #171), con la decisión D-066. **Aplica** los ADR 0041 y 0040 sin supersederlos; `0010_maps` y `user_version` 11 siguen intactas, v3 no se convierte y no hay editor raster ni dependencias. Se anota la nota de verificación 2C-b en el ADR 0041. |
| 2026-12-03 | Se enmienda el ADR 0039 (#191, rebanada 172B de #172) sin subir la versión del documento: el array `layers` admite cualquier permutación de las seis IDs canónicas, cada una exactamente una vez, y el orden canónico queda como valor por defecto. Motivo: orden Z editable y recuperable en el editor raster. Los documentos v4 existentes siguen válidos y no hay migración SQL (`0010_maps` y `user_version` 11 intactas). Se actualiza D-063. No hay ADR nuevo ni campo de orden aparte. |
