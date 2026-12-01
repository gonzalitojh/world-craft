# Proceso SDD de World Craft

> **Estado:** vigente desde el 12/11/2026; reescrito el 18/11/2026 para el
> pivote a aplicación de escritorio Windows.
> **Ámbito:** flujo de trabajo, puertas, task files, etiquetas, estados, hitos,
> publicación local-first, protección de ramas y mantenimiento documental.
> **Origen:** consolida [`plan-desarrollo.md`](plan-desarrollo.md) §4 y el
> [`registro-decisiones.md`](registro-decisiones.md) vigente.

## 1. Autoridad documental y regla de conflicto

World Craft separa las reglas obligatorias, el proceso canónico, el equipo y la
implementación operativa:

| Nivel | Documento | Contenido |
|---|---|---|
| 1 | [`AGENTS.md`](../AGENTS.md) | Reglas obligatorias, Definition of Ready y Definition of Done. |
| 2 | `docs/proceso-sdd.md` | Este documento: flujo, puertas, task files, etiquetas, estados, hitos y publicación. |
| 3 | [`docs/agentes.md`](agentes.md) | Equipo de agentes, responsabilidades e invocación. |
| 4 | `.opencode/agents/*.md` | Implementación operativa de cada agente. |

**Regla de conflicto:**

1. Si una instrucción contradice `AGENTS.md`, mandan las reglas de `AGENTS.md`.
   El agente se detiene y pide confirmación al usuario.
2. Si un agente operativo contradice este documento, manda este documento y se
   corrige el agente en la misma tarea.
3. El plan y el registro de decisiones son la referencia de origen. Si una
   decisión posterior del registro modifica el plan, prevalece la entrada más
   reciente del registro; este documento y los agentes se actualizan para
   reflejarla.
4. Este documento no redefine el alcance del producto: eso corresponde al plan
   aprobado y al registro de decisiones.

## 2. Principios

1. **Issue-first.** Toda funcionalidad nace de una issue con contexto, alcance,
   criterios de aceptación, dependencias, labels y una variante de modelo
   recomendada (`variant: *`). Las tareas internas pequeñas pueden usar un task
   file local sin issue.
2. **Local-first.** El trabajo termina por defecto en una rama y un commit
   locales. No hay push ni PR sin confirmación explícita del usuario.
3. **Una issue, un task file.** Cada tarea tiene un único task file que refleja
   su estado real.
4. **No se saltan las puertas que aplican.** Implementación, QA y revisión local
   son obligatorias en todo código; planificación, seguridad, documentación y
   diseño se exigen según los disparadores de la sección 3.2 y la Definition of
   Done.
5. **Trazabilidad.** La issue, el task file, la rama, el commit y la PR cuentan
   la misma historia.
6. **La documentación es parte del trabajo.** No es una fase opcional ni un
   arreglo posterior.
7. **Datos a salvo.** Ninguna actualización, migración o desinstalación puede
   borrar ni corromper los datos del usuario.
8. **Coste cero, privacidad y portabilidad.** Todo servicio cabe en un plan
   gratuito; los datos son locales, privados, exportables y recuperables.
9. **Sin referencias muertas.** No se presentan como existentes rutas, scripts,
   workflows, labels, hitos o estados que no existan en este repositorio. Las
   rutas previstas se citan como código y con la issue que las creará.

## 3. Flujo y puertas

### 3.1 Flujo completo

```text
Issue abierta (label ai + status: todo + variant: *)
  → adopción: comprobar labels, variante y tamaño; crear tasks/task-issue-<N>.json
  → planificación: task-architect si hay decisión o riesgo; si no, plan de una página
  → implementación (tdd-ddd-architect; ui-ux-designer si hay UI)
  → QA (qa-reviewer); si falla, vuelve a implementación
  → seguridad solo si hay superficie sensible; si hay HIGH, vuelve a implementación
  → documentación de lo que aplique (ADR, manual, changelog, agentes)
  → publisher en modo preparar: rama + commit + diff, SIN push
  → revisión del usuario en local
  → E2E completo del lote antes de fusionar en dev
  → publicación explícita: push + PR contra dev, sin keywords de cierre
  → merge en dev → issue cerrada con status: done
  → el usuario promueve dev a main cuando la versión es estable
```

No existe un modo autónomo de CI ni publicación automática. El usuario revisa
en local antes de publicar. En tareas documentales, QA, seguridad y
documentación se resuelven con el checklist de la sección 9 sin subagentes
(sección 3.2).

### 3.2 Orquestación proporcional al riesgo

Cada subagente arranca con contexto limpio y vuelve a cargar su prompt y las
instrucciones del proyecto; además relee el task file y el diff. Por eso el
proceso escala las puertas al riesgo real del cambio (ADR 0037), no al hecho de
que sea «código» en bloque:

- **Implementación delegada.** Todo cambio de código de producto pasa por
  `tdd-ddd-architect`. `sdd-master` no implementa por su cuenta; las
  correcciones que pidan QA o seguridad también vuelven a él.
- **Planificación por disparador.** `task-architect` es obligatorio cuando hay
  módulo nuevo, IPC, esquema o migración, dependencia, decisión abierta, varios
  módulos o un plan incompleto. En el resto, el maestro escribe un plan de una
  página y registra `no aplica` con el motivo en `agents.planning`.
- **UI por alcance.** `ui-ux-designer` interviene siempre que haya UI; produce
  contrato completo solo para pantallas, componentes o tokens nuevos y, en
  modificaciones de lo existente, revisa el resultado contra el sistema de
  diseño.
- **QA única.** `qa-reviewer` revisa todo cambio de código en una sola pasada.
  Comprueba el diff y la evidencia registrada; no repite la suite completa si el
  implementador ya la ejecutó, salvo duda fundada.
- **Seguridad por superficie.** `security-champion` es obligatorio si el diff
  toca `src/main`, `src/preload`, `src/shared`, IPC, CSP, dependencias,
  SQLite/migraciones, archivos, export/import, subidas o actualizaciones. En
  renderer puro, el escaneo de secretos del checklist de QA basta y `security`
  queda `no aplica` con motivo.
- **Documentación por efecto.** `documentation-sync` interviene cuando hay ADR,
  arquitectura, persistencia, proceso o agentes. Si solo cambian manual y
  changelog, el implementador hace la edición mínima y lo registra.
- **Sin repeticiones.** Una revisión opcional solo si aporta algo nuevo. El
  task file registra el agente de cada puerta o `no aplica` con su motivo; una
  puerta obligatoria sin registro se considera no superada.
- **Paralelismo.** QA y seguridad se pueden lanzar en el mismo turno cuando
  ambas aplican; la documentación puede prepararse en cuanto el código está
  congelado.
- **Tareas documentales o de proceso.** No invocan subagentes: el checklist de
  la sección 9 y el escaneo de secretos se resuelven en la propia tarea.
- El proceso se consulta primero en la skill `repo-map`; `docs/proceso-sdd.md`
  completo se abre solo si cambia el proceso.

### 3.3 Puertas

| Transición | Responsable | Evidencia |
|---|---|---|
| Issue → adopción | `sdd-master` | Issue abierta con `ai`; labels corregidos, incluido un `variant: *`; comprobación de tamaño y troceo si aplica; `tasks/task-issue-<N>.json` creado con estado `created` y `model_variant`. |
| `created` → `planned` | `sdd-master` + `task-architect` (disparadores de la sección 3.2) | Plan de una página en el campo `plan`; alcance, archivos, pasos, riesgos, pruebas e impacto documental; aprobación del usuario registrada en `validation`; `agents.planning` actualizado. |
| `planned` → `implemented` | `tdd-ddd-architect` (siempre) + `ui-ux-designer` (si hay UI) | Diff implementado; pruebas y comprobaciones locales ejecutadas; `agents.implementation` y `agents.ui` actualizados; task file actualizado. |
| `implemented` → `validated` | `qa-reviewer`, o checklist documental en tareas documentales | Informe breve de QA con criterios, spec E2E afectado, ventana, temas, accesibilidad, datos y manual; `qa.result` = `PASS`. |
| `validated` → `security-cleared` | `security-champion` si hay superficie sensible; si no, escaneo de secretos en QA | Informe de seguridad; sin hallazgos HIGH; `security.result` = `PASS` o `no aplica` con motivo. |
| `security-cleared` → `documented` | `documentation-sync` si hay ADR, arquitectura, persistencia o proceso; si no, edición mínima del implementador | ADR, manual, changelog, `AGENTS.md`, `docs/proceso-sdd.md`, `docs/agentes.md` o `docs/arquitectura.md` actualizados según aplique; campos `documentation.*` completos. |
| `documented` → `review` | `publisher` en modo `preparar` | Rama local, commit y diff; comandos de prueba; sin push ni PR. |
| `review` → `published` | `publisher` en modo `publicar` | Confirmación explícita del usuario; PR contra `dev`; bloque `pr` añadido; issue en `status: needs-review`. |
| `published` → issue cerrada | Usuario (merge) + `sdd-master` | Suite E2E completa del lote ejecutada y registrada; PR fusionada en `dev`; issue cerrada con `status: done`; task file conservado en `published`. |
| Cualquier estado → `blocked` | `sdd-master` | Motivo escrito en el task file; label `status: blocked`; `needs-decision` si falta una decisión. |
| `blocked` → estado anterior | `sdd-master` | Decisión del usuario registrada o fallo resuelto; se retira `status: blocked` y se reanuda desde la última puerta superada. |

Antes de fusionar un lote de PRs en `dev` se ejecuta **una vez** la suite E2E
completa y el resultado se anota en el task file de la PR que abre el lote. Los
issues siguientes del mismo lote ejecutan solo el spec E2E afectado.

### 3.4 Camino bloqueado y reanudación

- `blocked` no es un estado final. Se usa cuando falta una decisión del usuario
  o cuando un fallo se repite y no se puede avanzar.
- Si falta una decisión, se añade `needs-decision` además del estado
  `status: blocked`. La decisión se registra en el task file (`validation.notes`)
  y, si es arquitectónica, en un ADR.
- Al reanudar, se retira `status: blocked` y se vuelve al último estado
  superado. No se reinicia el trabajo desde cero ni se borra el historial.
- Si el bloqueo afecta a una regla de `AGENTS.md`, el agente se detiene y pide
  confirmación antes de continuar.

### 3.5 Significado de `review` y `published`

- **`review`**: existe una rama y un commit locales, pero **no hay PR**. El
  usuario puede probar el cambio en su máquina. Es el estado por defecto al
  terminar una tarea.
- **`published`**: la rama se ha subido y existe una PR contra `dev`. La issue
  sigue abierta hasta el merge.
- **No existe un estado local `done`.** Cuando la PR se fusiona en `dev`, la
  issue pasa a `status: done` y se cierra; el task file se conserva en
  `published` como registro histórico.

## 4. Task files

### 4.1 Nombres

| Archivo | Uso |
|---|---|
| `tasks/task-issue-<N>.json` | Tarea asociada a una issue de GitHub. `<N>` es el número de la issue. |
| `tasks/task-local-<slug>.json` | Tarea interna pequeña sin issue. `<slug>` es un identificador en kebab-case. |
| `tasks/task-example.json` | Ejemplo ficticio y válido del esquema. No corresponde a ninguna tarea real. |

El ejemplo canónico es
[`tasks/task-example.json`](../tasks/task-example.json). Cualquier tarea nueva
debe ser coherente con él y con este apartado.

### 4.2 Esquema

Plantilla de creación (`status: created`, sin bloque `pr`):

```json
{
  "title": "Título de la tarea",
  "description": "Contexto, alcance y referencia a la issue",
  "status": "created",
  "model_variant": "high",
  "issue": {
    "number": 0,
    "url": "https://github.com/gonzalitojh/world-craft/issues/0",
    "title": "Título de la issue"
  },
  "acceptance_criteria": [
    "Criterio verificable"
  ],
  "definition_of_done": [
    "Elemento de la Definition of Done"
  ],
  "plan": "Resumen del plan aprobado",
  "validation": {
    "result": "pendiente",
    "date": null,
    "notes": ""
  },
  "agents": {
    "planning": "pendiente",
    "implementation": "pendiente",
    "ui": "pendiente",
    "qa": "pendiente",
    "security": "pendiente",
    "documentation": "pendiente",
    "publisher": "pendiente",
    "notes": ""
  },
  "qa": {
    "result": "pendiente",
    "notes": ""
  },
  "security": {
    "result": "pendiente",
    "findings": [],
    "notes": ""
  },
  "documentation": {
    "adr": null,
    "manual": "no aplica",
    "changelog": null,
    "agents": null
  }
}
```

Esta plantilla es la de creación: `status: created` y **sin** bloque `pr`. El
bloque `pr` se añade solo cuando la PR ya existe.

#### Bloque `pr` (solo tras publicar)

```json
{
  "pr": {
    "number": 0,
    "url": "https://github.com/gonzalitojh/world-craft/pull/0",
    "title": "Título de la PR",
    "branch": "docs/issue-0-slug",
    "commit": "abc1234"
  }
}
```

El ejemplo publicado completo, con `status: published` y el bloque `pr`, está
en [`tasks/task-example.json`](../tasks/task-example.json).

### 4.3 Campos, tipos y valores permitidos

| Campo | Tipo | Obligatorio | Valores permitidos |
|---|---|---|---|
| `title` | string | Sí | Título breve de la tarea. |
| `description` | string | Sí | Contexto, alcance y relación con la issue. |
| `status` | string | Sí | `created`, `planned`, `implemented`, `validated`, `security-cleared`, `documented`, `review`, `published`, `blocked`. |
| `model_variant` | string | Sí en `task-issue-<N>`; opcional en `task-local-<slug>` | `default`, `low`, `high`, `max`; copia local del label `variant: *`. |
| `issue` | object | Sí en `task-issue-<N>`; omitido en `task-local-<slug>` | `number` (entero), `url` (URL de GitHub), `title` (string). |
| `acceptance_criteria` | string[] | Sí | Al menos un criterio verificable. |
| `definition_of_done` | string[] | Sí | Al menos un elemento comprobable. |
| `plan` | string | Sí | Puede estar vacío solo en `created`; en el resto, resumen de una página (máx. ~4.000 caracteres, sección 4.5). |
| `validation.result` | string | Sí | `pendiente`, `user-approved`, `user-validated`. Se recomienda `user-approved` en archivos nuevos; `user-validated` se conserva por compatibilidad con tareas anteriores. |
| `validation.date` | string o null | Sí | `YYYY-MM-DD` o `null` si está pendiente. |
| `validation.notes` | string | Sí | Decisión o comentario del usuario; vacío si está pendiente. |
| `agents.planning` | string | Sí en tareas nuevas | `task-architect`, `no aplica` o `pendiente`; `no aplica` cuando no se cumple ningún disparador de la sección 3.2 o en tarea documental, con motivo en `agents.notes`. |
| `agents.implementation` | string | Sí en tareas nuevas | `tdd-ddd-architect`, `no aplica` o `pendiente`; `no aplica` solo en tareas documentales. |
| `agents.ui` | string | Sí en tareas nuevas | `ui-ux-designer`, `no aplica` o `pendiente`; `no aplica` si no hay cambio visible. |
| `agents.qa` | string | Sí en tareas nuevas | `qa-reviewer`, `no aplica` (checklist documental) o `pendiente`. |
| `agents.security` | string | Sí en tareas nuevas | `security-champion`, `no aplica` (sin superficie sensible o tarea documental) o `pendiente`; el motivo va en `agents.notes`. |
| `agents.documentation` | string | Sí en tareas nuevas | `documentation-sync`, `no aplica` (solo manual/changelog o edición documental) o `pendiente`. |
| `agents.publisher` | string | Sí en tareas nuevas | `publisher`, `no aplica` (commit local directo documental) o `pendiente`. |
| `agents.notes` | string | Sí en tareas nuevas | Motivo de los `no aplica` y cualquier incidencia de invocación. |
| `qa.result` | string | Sí | `pendiente`, `PASS`, `FAIL`. |
| `qa.notes` | string | Sí | Resumen del informe de QA. |
| `security.result` | string | Sí | `pendiente`, `PASS`, `FAIL`. |
| `security.findings` | string[] | Sí | Hallazgos con severidad y estado; vacío si no hay. |
| `security.notes` | string | Sí | Resumen del escaneo. |
| `documentation.adr` | string o null | Sí | Ruta del ADR o `null` si no aplica. |
| `documentation.manual` | string | Sí | Ruta del manual, `pendiente` o `no aplica`. |
| `documentation.changelog` | string o null | Sí | Ruta o entrada del changelog; `null` si no aplica o no existe. |
| `documentation.agents` | string o null | Sí | Ruta del documento de agentes actualizado; `null` si no aplica. |
| `pr.number` | integer | Solo tras publicar | Número de la PR. |
| `pr.url` | string | Solo tras publicar | URL de la PR. |
| `pr.title` | string | Solo tras publicar | Título de la PR. |
| `pr.branch` | string | Solo tras publicar | Rama publicada. |
| `pr.commit` | string | Solo tras publicar | SHA corto del commit publicado. |

No se inventan campos nuevos sin actualizar este documento. Los campos
desconocidos de un task file existente se conservan al actualizarlo.
`model_variant` es obligatorio en los task files de issue.

### 4.4 Reglas de actualización

1. El task file se crea al adoptar la tarea, con `status: created`.
2. Se actualiza en cada transición de estado, en la misma tarea que la provoca.
   No se deja desactualizado ni se avanza una puerta sin reflejarla.
3. `pr` se añade **solo** después de crear la PR. Nunca antes.
4. No se elimina historial ni se reescriben resultados anteriores. Los informes
   de QA y seguridad se resumen, no se borran.
5. `blocked` se documenta con el motivo en `notes`; al reanudar se vuelve al
   último estado superado.
6. Tras el merge, el task file se conserva en `published` como registro. La
   issue se cierra con `status: done`; no se inventa un estado local `done`.
7. Los task files de tareas cerradas no se reescriben salvo para corregir un
   error tipográfico evidente, y nunca para cambiar la historia de la tarea.
8. Al adoptar la issue se copia el label `variant: *` en `model_variant`. Si el
   usuario elige otra variante, se anota en `validation.notes`.
9. `agents` se completa en cada puerta con el subagente usado. `no aplica` solo
   vale con el motivo en `agents.notes`; una puerta obligatoria sin registro se
   considera no superada. Los task files anteriores al campo no se reescriben:
   su historial queda en `validation.notes`.
10. El plan y los informes respetan el presupuesto de la sección 4.5.

### 4.5 Presupuesto de artefactos

Un task file es un registro, no un documento de diseño (ADR 0037):

- `plan`: máximo ~4.000 caracteres (una página). Secciones: alcance, archivos,
  pasos, riesgos, pruebas y documentos. Sin bloques de código largos ni
  contratos completos; eso vive en el código, el ADR o el PR.
- `validation.notes`, `qa.notes` y `security.notes`: máximo 1.200 caracteres
  cada uno, con el comando, su resultado y la ruta de la evidencia. Los informes
  largos van al PR o a un documento de `docs/` si aportan valor permanente.
- `agents.notes`: máximo 800 caracteres, con el motivo de cada `no aplica`.
- El archivo completo no debería pasar de 15 KB. Si se acerca a 25 KB, la tarea
  está mal acotada: se trocea (regla 9 de `AGENTS.md`) o se archiva el detalle
  fuera del task file.
- Los task files históricos no se reescriben para aplicar este presupuesto.

## 5. Etiquetas, estados e hitos

La taxonomía es **cerrada**. No se crean labels, estados ni hitos nuevos sin
actualizar este documento y el repositorio, con aprobación del usuario.

### 5.1 Tipos

`type: feature`, `type: bug`, `type: chore`, `type: docs`, `type: design`,
`type: testing`, `type: refactor`, `type: content`.

Cada issue tiene **exactamente un** label de tipo. Si falta o está claramente
mal clasificado, `sdd-master` lo corrige; si hay duda, pregunta.

### 5.2 Áreas

`area: agents`, `area: architecture`, `area: infra`, `area: desktop`,
`area: persistence`, `area: packaging`, `area: data`, `area: worlds`,
`area: entities`, `area: graph`, `area: maps`, `area: writing`, `area: game`,
`area: search`, `area: ui`, `area: docs`, `area: security`, `area: qa`.

Cada issue tiene **al menos un** área. `area: auth` ya no existe: World Craft
es una aplicación local de un solo usuario, sin cuentas ni permisos remotos.

### 5.3 Estados

| Estado local del task file | Label de la issue | Cuándo |
|---|---|---|
| `created`, `planned` | `status: todo` | Adoptada, aún no implementada. |
| `implemented`, `validated`, `security-cleared`, `documented` | `status: in-progress` | Trabajo activo. |
| `review` | `status: needs-review` | Commit local listo, sin PR. |
| `published` | `status: needs-review` | PR creada, pendiente de merge. |
| `blocked` | `status: blocked` | Falta una decisión o hay un fallo repetido. |
| — | `status: done` | PR fusionada en `dev` e issue cerrada. |

Cada issue tiene **exactamente un** label de estado. Antes de añadir uno, se
retiran los demás `status: *`. `status: done` no se usa hasta el merge.

### 5.4 Prioridad y tamaño

- Prioridad: `priority: p0` (bloqueante), `priority: p1` (alta),
  `priority: p2` (media), `priority: p3` (baja).
- Tamaño: `size: s` y `size: m` caben en una sesión; `size: l` y `size: xl`
  requieren un plan de troceo antes de adoptar. Un `size: m` que supere los
  disparadores de la regla 9 de `AGENTS.md` también se divide.

Cada issue tiene **exactamente una** prioridad y **exactamente un** tamaño.

### 5.5 Otros labels

- `ai`: la issue está lista para ser trabajada por agentes. Las plantillas de
  issue no lo añaden automáticamente: se aplica tras el triaje, para que una
  issue externa en un repositorio público no sea adoptada sin revisión.
- `needs-decision`: requiere una decisión del usuario antes de continuar. Es
  una **bandera**, no un estado: no sustituye a `status: *`. Una issue con
  `needs-decision` nunca se adopta hasta que el usuario la resuelva.
- `future`: backlog, fuera del MVP.

#### Variantes de modelo

Cada issue tiene **exactamente un** label de variante, que es una recomendación
para la sesión de OpenCode:

- `variant: default`: sin variante explícita, comportamiento por defecto para
  tareas simples y no ambiguas.
- `variant: low`: trabajo mecánico, repetitivo o totalmente especificado.
- `variant: high`: implementación, pruebas, QA y documentación estándar.
- `variant: max`: problemas ambiguos, transversales o de alto riesgo.

La recomendación se justifica en la sección «Variante recomendada» de la issue
y se copia al task file en `model_variant`. La tabla de decisión está en
[`variantes-modelo.md`](variantes-modelo.md). La variante es una guía, no una
obligación: el usuario puede elegir otra y anotarlo en `validation.notes`.
Los subagentes **no fijan modelo ni variante**: heredan el modelo de la sesión.

### 5.6 Hitos

- `M0 · Fundaciones de escritorio`
- `M1 · Núcleo local`
- `M1.5 · Rediseño visual`
- `M2 · Mapas y grafo`
- `M3 · Escritura`
- `M4 · Juego creativo`
- `M5 · Calidad y distribución`
- `Backlog`

Cada issue tiene **exactamente un** hito. `Backlog` es el hito de las tareas
fuera del MVP.

### 5.7 Sincronización task file → label

0. Al adoptar la issue, se comprueba que existe exactamente un `variant: *`;
   si falta, se recomienda y se añade. El label no cambia con el estado.
1. Al crear el task file, la issue pasa a `status: todo`.
2. Al empezar la implementación, a `status: in-progress`.
3. Al terminar el commit local, a `status: needs-review`.
4. Al crear la PR, sigue en `status: needs-review`.
5. Al bloquearse, a `status: blocked`.
6. Al fusionar la PR en `dev`, a `status: done` y se cierra la issue.

Si la operación de labels falla por red o rate limit, se anota y se continúa:
el task file sigue siendo la fuente de verdad local.

## 6. Definition of Ready y Definition of Done

Las checklists completas están en [`AGENTS.md`](../AGENTS.md). Este documento
fija la **evidencia** que debe quedar registrada.

### 6.1 Definition of Ready

- Issue abierta, con contexto, alcance, criterios de aceptación, dependencias y
  labels completos.
- Exactamente un label `variant: *`, con la recomendación justificada.
- Cabe en una sesión: no supera los disparadores de troceo de la regla 9 de
  `AGENTS.md`.
- Sin `needs-decision`, o con la decisión ya tomada y registrada.
- Task file creado con el esquema de este documento.
- Plan aprobado antes de implementar.
- Para tareas documentales: documentos afectados, rutas previstas y fuentes
  identificadas.

La evidencia de Ready es la propia issue más el task file en `created` o
`planned`, con `validation.result` distinto de `pendiente` cuando ya hay
decisión.

### 6.2 Definition of Done

La evidencia esperada por puerta es:

| Puerta | Evidencia |
|---|---|
| Agentes | `agents.*` con el subagente de cada puerta; `no aplica` justificado en `agents.notes`. |
| Implementación | Diff revisado; typecheck, lint, formato, tests y build en verde cuando existan. |
| QA | `qa.result` = `PASS`; spec E2E afectado y evidencia de ventana, temas y axe cuando haya UI. |
| Seguridad | `security.result` = `PASS` sin HIGH, o `no aplica` con motivo si no hay superficie sensible. |
| Documentación | `documentation.*` completo; manual actualizado si el cambio es visible. |
| Variante | `model_variant` coincide con el label `variant: *`; la variante usada está anotada si difiere. |
| Artefactos | `plan` de una página y notas dentro del presupuesto de la sección 4.5. |
| Revisión local | Rama, commit y comandos de prueba; sin push ni PR. |
| Publicación | PR contra `dev`, bloque `pr` y issue en `status: needs-review`. |
| Merge | Suite E2E completa del lote en verde; issue cerrada con `status: done`; task file conservado en `published`. |

**Pruebas.** Cada issue ejecuta typecheck, lint, formato, unitarios, componentes,
integración y el spec E2E del flujo afectado. La suite E2E completa se ejecuta
una vez por lote antes de fusionar en `dev`, no por issue. La matriz de ventana,
temas y axe vive en los specs (`design-v2`, `visual-audit`, `accessibility` y el
spec de la función) y no se repite a mano si el spec cubre la pantalla tocada.
Un spec inestable se cuarentena con su issue y no bloquea tareas ajenas; se
confirma en aislamiento antes de declararlo ajeno.

La estrategia de pruebas del plan §3.2 D11 (Vitest, Testing Library, Playwright
Electron, axe, gitleaks y auditoría de dependencias) se aplica en las puertas
de implementación y QA, y en la de seguridad para el escaneo de secretos.

### 6.3 Variante documental

Además de la checklist de `AGENTS.md`, una tarea documental debe demostrar:

- JSON válido en todos los archivos modificados.
- Enlaces Markdown locales resueltos; las rutas previstas se citan como código,
  no como enlaces.
- No se presentan como existentes rutas, scripts, workflows, labels, hitos o
  estados inexistentes, ni se referencian aplicaciones o automatizaciones
  ajenas. Las rutas previstas se citan como código y con la issue que las
  creará.
- Coherencia literal de estados, labels y hitos entre `AGENTS.md`, este
  documento y los agentes operativos que los referencien. `docs/agentes.md` se
  revisa solo para equipo, responsabilidades e invocación.
- Fences Markdown pares y `git diff --check` limpio.
- Task file con los campos `documentation.*` actualizados.

## 7. Publicación local-first

### 7.1 Modos

| Modo | Cuándo | Qué hace |
|---|---|---|
| `preparar` | Por defecto, tras las puertas que apliquen | Rama + commit + diff locales. Sin push ni PR. |
| `publicar` | Solo con confirmación explícita del usuario | Push de la rama, PR contra `dev` y task file en `published`. |

Si no está claro qué modo quiere el usuario, se usa `preparar` y se pregunta
antes de publicar.

### 7.2 Precondiciones

Antes de preparar o publicar:

- QA superado y, si había superficie sensible, seguridad sin hallazgos HIGH;
  `security: no aplica` con motivo cuando no aplicaba.
- Documentación actualizada y registrada en el task file.
- Task file completo y coherente con la issue.
- Diff revisado, sin cambios ajenos ni ruido de fin de línea.
- Sin secretos, credenciales, correos reales ni artefactos de build.
- La rama no es `main` ni `dev`.

### 7.3 Modo `preparar`

1. Comprobar repositorio, rama, estado y últimos commits:
   ```bash
   git status --short
   git branch --show-current
   git log --oneline -5
   ```
2. Reutilizar la rama de la tarea o crearla desde `dev`:
   ```bash
   git fetch origin --prune
   git checkout -b <tipo>/issue-<N>-<slug> origin/dev
   ```
   Si `origin/dev` no existe, detenerse y reportar el error.
3. Revisar el diff y descartar cambios ajenos:
   ```bash
   git diff
   git diff --cached
   git status --short
   ```
4. Actualizar el task file a `review`, completar `qa`, `security` y
   `documentation`, y **no** añadir `pr`.
5. Añadir solo los archivos de la tarea, con rutas explícitas:
   ```bash
   git add <archivo1> <archivo2> ...
   ```
   Nunca `git add .`.
6. Hacer el commit con mensaje convencional:
   ```bash
   git commit -m "docs: descripción breve de la tarea"
   ```
7. **No hacer push ni crear PR.**
8. Informar de la rama, el SHA corto, el diff stat, los comandos de prueba, los
   comandos exactos para publicar y la confirmación de que no se ha subido nada.

### 7.4 Modo `publicar`

1. **Confirmación explícita.** La petición debe estar en el mensaje actual del
   usuario y referirse a publicar. Un «ok», «adelante» o «está bien» genérico
   obliga a preguntar: «¿Quieres que haga push y abra la PR contra `dev`?».
2. Verificar que la rama y el commit existen, que QA, seguridad y documentación
   están completos y que no hay secretos.
3. Subir la rama:
   ```bash
   git push -u origin <rama>
   ```
4. Crear la PR contra `dev`:
   ```bash
   gh pr create --base dev --title "<título>" --body-file <archivo-body>
   ```
   El body incluye resumen, tarea relacionada, cambios, pruebas y ADR. **No**
   incluye keywords de cierre (`Closes #N`, `Fixes #N`).
5. Añadir el bloque `pr`, cambiar el estado a `published`, hacer commit del task
   file y subirlo a la misma rama.
6. Actualizar la issue a `status: needs-review`, retirando los demás labels de
   estado.
7. Devolver la URL de la PR y recordar que la issue se cierra al fusionar.

### 7.5 Post-merge

- La PR se fusiona en `dev`.
- La issue se cierra y pasa a `status: done`.
- El task file se conserva en `published`; no se cambia a un estado local
  `done`.
- Solo el usuario promueve `dev` a `main` cuando considera que la versión es
  estable.

### 7.6 Prohibiciones

- Nunca push directo a `main` ni PR contra `main`.
- Nunca publicar sin confirmación explícita.
- Nunca keywords de cierre en la PR.
- Nunca `git add .`; siempre rutas explícitas.
- Nunca publicar con secretos, credenciales o hallazgos HIGH sin resolver.
- Nunca hacer force push a `dev` o `main`.
- Nunca commitear `.env`, claves, tokens, `node_modules/`, `dist/`, `release/`
  ni artefactos de build.

### 7.7 Protección de ramas y administración del repositorio

El repositorio es **público** y usa licencia **MIT**. El contenido de la
aplicación es local y privado: la visibilidad afecta al código, no a los datos
de los usuarios.

- **Rulesets.** `protect-dev` y `protect-main` están activos sobre
  `refs/heads/dev` y `refs/heads/main`. Prohíben el borrado y el force push y
  exigen Pull Request con 0 aprobaciones y resolución de hilos.
- **Bypass.** `protect-dev` no tiene bypass. En `protect-main` solo el
  propietario puede saltarse las reglas para promover `dev` a `main` cuando la
  versión es estable.
- **Required status checks.** `protect-dev` y `protect-main` exigen los checks
  `lint`, `typecheck`, `test` y `build`, que son los jobs de
  `.github/workflows/ci.yml`; `build` pasó a required en #69. `package` sigue
  sin ser required hasta M5 para no bloquear cada PR con un empaquetado NSIS
  lento. No exigen que la rama esté al día
  (`strict_required_status_checks_policy = $false`), para no re-ejecutar la CI
  tras cada merge en `dev`.
- **Seguridad del repositorio.** Escaneo de secretos, push protection y reporte
  privado de vulnerabilidades activos; el borrado automático de la rama al
  fusionar está activado y los permisos de GitHub Actions son de solo lectura por
  defecto.
- **Confirmación explícita.** Cambiar la visibilidad, la licencia, los rulesets,
  las etiquetas o cualquier otra configuración administrativa exige una
  petición explícita del usuario. El publisher no altera la administración del
  repositorio.
- **Scripts de mantenimiento.** `scripts/sync-labels.ps1` sincroniza de forma
  idempotente las 46 etiquetas canónicas y lista las extra sin borrarlas;
  `scripts/set-branch-protection.ps1` crea o actualiza los rulesets por nombre,
  admite `-DryRun` y recibe `-RequiredChecks` (por defecto `lint`, `typecheck`,
  `test` y `build`). Ambos son herramientas locales: no publican ni abren PRs.

## 8. Documentación y mantenimiento

### 8.1 Mapa de documentos

| Documento | Estado | Uso |
|---|---|---|
| [`AGENTS.md`](../AGENTS.md) | Vigente | Reglas obligatorias, Definition of Ready y Definition of Done. |
| `docs/proceso-sdd.md` | Vigente | Proceso canónico, task files, etiquetas, estados, hitos y publicación. |
| [`docs/plan-desarrollo.md`](plan-desarrollo.md) | Vigente | Plan aprobado y alcance. No se reescribe por cada tarea. |
| [`docs/registro-decisiones.md`](registro-decisiones.md) | Vigente | Registro append-only de decisiones de producto y arquitectura. |
| [`docs/agentes.md`](agentes.md) | Vigente | Equipo de agentes y responsabilidades. |
| [`tasks/task-example.json`](../tasks/task-example.json) | Vigente | Ejemplo válido del esquema de task files. |
| [`docs/variantes-modelo.md`](variantes-modelo.md) | Vigente | Política de variantes de modelo por issue. |
| [`docs/arquitectura.md`](arquitectura.md) | Vigente | Procesos, capas, flujos y límites de confianza. |
| [`docs/persistencia.md`](persistencia.md) | Vigente | SQLite, `userData`, assets, migraciones y copias. |
| [`docs/base-de-datos/esquema.md`](base-de-datos/esquema.md) | Vigente | Diccionario de tablas, columnas e índices. |
| [`docs/base-de-datos/migraciones.md`](base-de-datos/migraciones.md) | Vigente | Versionado, aplicación y reversión de migraciones. |
| [`docs/continuidad.md`](continuidad.md) | Vigente | Copias, restauración y recuperación. |
| [`docs/calidad/plan-de-pruebas.md`](calidad/plan-de-pruebas.md) | Vigente | Estrategia de pruebas y calidad. |
| [`docs/diseno/sistema-de-diseno.md`](diseno/sistema-de-diseno.md) | Vigente | Tokens, componentes, temas y accesibilidad. |
| [`docs/internacionalizacion.md`](internacionalizacion.md) | Vigente | Catálogo tipado, locale y formatos. |
| [`docs/manual-de-usuario.md`](manual-de-usuario.md) | Vigente | Manual no técnico de la aplicación. |
| [`docs/cambio-a-escritorio.md`](cambio-a-escritorio.md) | Vigente | Inventario del pivote, archivos eliminados, issues y cuentas a cerrar. |
| `.github/ISSUE_TEMPLATE/task.md` | Vigente | Plantilla de issue con sección de variante recomendada. |
| `.github/ISSUE_TEMPLATE/feature.yml`, `bug.yml`, `chore.yml`, `decision.yml` | Vigente | Formularios de issue por tipo, con contexto, alcance, dependencias, variante, criterios y notas; la de decisión añade problema, opciones, recomendación, consecuencias e issues afectadas. |
| `.github/ISSUE_TEMPLATE/config.yml` | Vigente | Deshabilita las issues en blanco y enlaza el proceso SDD y `AGENTS.md`. |
| `.github/pull_request_template.md` | Vigente | Plantilla de PR: resumen, issue, cambios, pruebas, documentación, UI, seguridad y base `dev`. |
| `.github/workflows/ci.yml` y `.github/actions/setup` | Vigente | CI de PR y push a `dev`/`main`: jobs `lint` (con `format:check`), `typecheck`, `test` y `build` (con `db:check` y `verify:build`) como required checks, `package` en Windows no required y `gitleaks` y `audit` no bloqueantes. |
| `.github/dependabot.yml` | Vigente | Actualizaciones semanales de npm y GitHub Actions contra `dev`, agrupadas por minor y patch. |
| `scripts/sync-labels.ps1` | Vigente | Sincronización idempotente de las 46 etiquetas canónicas; no borra etiquetas extra. |
| `scripts/set-branch-protection.ps1` | Vigente | Crea o actualiza los rulesets `protect-dev` y `protect-main` con sus required checks; admite `-RequiredChecks` y `-DryRun`. |
| `LICENSE` | Vigente | Licencia MIT con titular `gonzalitojh`. |
| `SECURITY.md` | Vigente | Alcance y reporte privado de vulnerabilidades. |
| `.opencode/agents/*.md` | Vigente | Implementación operativa de cada agente. |
| `.opencode/repo-map.md` | Vigente | Mapa de qué documento cargar y reglas de uso eficiente del contexto; se registra en `instructions`. |
| `.opencode/skills/repo-map/SKILL.md` | Vigente | Resumen operativo del proceso (puertas, estados, task files, labels y publicación) para no abrir este documento completo. |
| `docs/adr/` | Vigente | ADRs con contexto, decisión, alternativas, consecuencias y riesgos; índice en `docs/adr/README.md`. |
| `README.md` | Vigente | Qué es World Craft, requisitos, arranque, scripts, calidad y enlaces. |
| `CONTRIBUTING.md` | Vigente | Issue-first, ramas, commits, PRs, changelog, comandos de calidad, seguridad y coste. |
| `CHANGELOG.md` | Vigente | Cambios relevantes por versión con Keep a Changelog y Semantic Versioning. |

Los documentos previstos que aún no existan se citan como código, no como
enlaces, hasta que se creen.

### 8.2 Cuándo actualizar cada documento

- **`AGENTS.md`:** al cambiar reglas obligatorias, Definition of Ready/Done o el
  resumen del flujo.
- **`docs/proceso-sdd.md`:** al cambiar puertas, estados, labels, hitos, esquema
  de task files, modos de publicación o verificación documental.
- **`docs/agentes.md`:** al añadir, eliminar, renombrar o cambiar las
  responsabilidades de un agente, o al cambiar la forma de invocarlos.
- **`.opencode/agents/*.md`:** junto con `AGENTS.md`, `docs/proceso-sdd.md` o
  `docs/agentes.md` según el cambio, para que la implementación operativa no
  derive de la especificación.
- **`.opencode/repo-map.md` y la skill `repo-map`:** al cambiar puertas,
  estados, esquema de task files, labels o publicación, para que el resumen
  siga coincidiendo con este documento.
- **Manual de usuario:** en la misma tarea que cambia algo visible para el
  usuario. Mientras una función esté prevista pero no implementada, se marca
  como **prevista**. Si el cambio es un ajuste de texto, estilo o estado dentro
  de una función existente, el implementador actualiza la sección afectada y el
  changelog; `documentation-sync` solo interviene si hay ADR, arquitectura,
  persistencia o proceso.
- **`docs/variantes-modelo.md`:** al cambiar la tabla de decisión, los labels
  `variant: *` o el campo `model_variant`.
- **`docs/adr/`:** ante una decisión de framework, librería, servicio, modelo de
  datos, almacenamiento, seguridad, distribución, temas, i18n, mapas o juego
  con consecuencias técnicas. Un ADR aceptado no se edita para cambiar la
  decisión: se crea otro que lo superseda. El índice y la plantilla viven en
  `docs/adr/README.md` y `docs/adr/0000-template.md`.
- **`CHANGELOG.md`:** cuando el cambio sea relevante para el usuario o la
  distribución.
- **`docs/arquitectura.md`, `docs/persistencia.md` y `docs/base-de-datos/`:**
  cuando cambian módulos, dependencias, flujos, esquema o migraciones.
- **`README.md` y `CONTRIBUTING.md`:** cuando cambian el arranque local, las
  variables de entorno, los scripts, la distribución, las ramas, los commits o
  la calidad.
- **`.github/workflows/ci.yml` y `.github/dependabot.yml`:** cuando cambian los
  jobs, los required checks, las versiones de las actions o la política de
  actualizaciones. En la misma tarea se revisan
  `scripts/set-branch-protection.ps1`, este documento, `README.md` y
  `CONTRIBUTING.md` si el cambio afecta a lo que ve quien contribuye.
- **`docs/plan-desarrollo.md`:** solo si cambia el alcance aprobado.
- **`docs/registro-decisiones.md`:** append-only; cada decisión nueva se añade
  sin reescribir las anteriores.

### 8.3 Protocolo de cambio documental

1. Antes de implementar, identificar los documentos afectados y las rutas que se
   crearán.
2. Actualizar la documentación en la misma tarea que el cambio.
3. Verificar enlaces, JSON, fences, referencias antiguas y coherencia de
   estados/labels/hitos.
4. Registrar el resultado en el task file (`documentation.adr`,
   `documentation.manual`, `documentation.changelog`, `documentation.agents`).
5. Si se detecta documentación obsoleta no relacionada con la tarea, anotarla y
   proponer una issue; no corregirla de tapadillo.

## 9. Verificación de tareas documentales

Toda tarea que toque documentación, agentes o proceso debe ejecutar estas
comprobaciones (PowerShell 5.1; Node.js no es un requisito):

```powershell
# 1. JSON válido de todos los task files
Get-ChildItem tasks/task-*.json | ForEach-Object {
  Get-Content -Raw $_.FullName | ConvertFrom-Json | Out-Null
}

# 2. Enlaces Markdown locales resueltos (documentos canónicos y agentes)
$docs = 'AGENTS.md', 'docs/proceso-sdd.md', 'docs/agentes.md',
        'docs/variantes-modelo.md', 'docs/plan-desarrollo.md',
        'docs/arquitectura.md', 'docs/persistencia.md',
        'docs/base-de-datos/esquema.md', 'docs/base-de-datos/migraciones.md',
        'docs/continuidad.md', 'docs/calidad/plan-de-pruebas.md',
        'docs/diseno/sistema-de-diseno.md', 'docs/internacionalizacion.md',
        'docs/manual-de-usuario.md', 'docs/cambio-a-escritorio.md'
$files = @($docs) + @(Get-ChildItem .opencode/agents/*.md | ForEach-Object { $_.FullName })
foreach ($file in $files) {
  $base = Split-Path $file -Parent
  if (-not $base) { $base = '.' }
  $text = Get-Content -Raw $file
  foreach ($m in [regex]::Matches($text, '\]\(([^)]+)\)')) {
    $target = $m.Groups[1].Value
    if ($target -match '^(https?:|#|mailto:)') { continue }
    $path = Join-Path $base (($target -split '#')[0])
    if (-not (Test-Path $path)) { Write-Output "ROTO: $file -> $target" }
  }
}

# 3. Rutas docs/... y tasks/... mencionadas en AGENTS.md
$text = Get-Content -Raw AGENTS.md
foreach ($m in [regex]::Matches($text, '(docs|tasks)/[A-Za-z0-9._/<>-]+')) {
  $path = $m.Value.TrimEnd('.', ',', ';', ':')
  if ($path -match '<|\*') { continue }
  if (-not (Test-Path $path)) { Write-Output "RUTA INEXISTENTE: $path" }
}

# 4. Referencias antiguas en documentos canónicos y agentes
Select-String -Path $files `
  -Pattern 'supabase|vercel|cloudflare|r2-adapter|RLS|allowlist|responsiv|360px|768px|PWA'

# 5. Fences Markdown pares, incluidos los indentados
foreach ($file in $files) {
  $count = (Get-Content $file | Where-Object { $_ -match '^\s*```' }).Count
  if ($count % 2 -ne 0) { Write-Output "FENCES IMPARES: $file ($count)" }
}

# 6. Espacios y conflictos, incluidos los archivos nuevos
# Se revisan sin stagear para no dejar intent-to-add ni pedir confirmación.
git diff --check
$nuevos = git ls-files --others --exclude-standard
foreach ($file in $nuevos) {
  $n = 0
  Get-Content $file | ForEach-Object {
    $n++
    if ($_ -match '[ \t]+$') { Write-Output "ESPACIOS: ${file}:$n" }
    if ($_ -match '^(<<<<<<<|=======|>>>>>>>)') {
      Write-Output "CONFLICTO: ${file}:$n"
    }
  }
}
```

En el paso 6, `git diff --check` cubre los cambios trackeados y el bucle cubre
los archivos nuevos sin stagearlos.

Además, se revisa manualmente que los estados, labels y hitos coincidan
literalmente entre `AGENTS.md`, este documento y todos los agentes operativos
que los referencien (`.opencode/agents/*.md`); `docs/agentes.md` se revisa solo
para equipo, responsabilidades e invocación. Cada issue tocada debe tener
exactamente un label `variant: *` y su `model_variant` debe coincidir con el
task file.

En tareas documentales o de proceso, este checklist sustituye a las puertas de
QA, seguridad y documentación con subagentes (sección 3.2): el resultado se
anota en `qa.notes` y `security.notes`, y `agents` refleja `no aplica` con el
motivo en `agents.notes`. El escaneo de secretos
comprueba al menos prefijos de claves (`sk-`, `ghp_`, `github_pat_`,
`AKIA`, `xox[baprs]-`), claves privadas, URLs con credenciales y correos reales
en el diff.

En toda tarea se comprueba además que el task file respeta el presupuesto de la
sección 4.5: plan de una página, notas de ocho líneas y archivo por debajo de
15 KB.

## 10. Historial de cambios

| Fecha | Origen | Cambio |
|---|---|---|
| 2026-11-12 | #3 (M0-02) | Versión inicial. Consolida el plan §4.3–4.6 y §4.8, las decisiones D-001–D-008 y la revisión de `AGENTS.md` y del flujo SDD. |
| 2026-11-14 | #48 (M0-13) | Añade labels `variant: *`, `model_variant` en el task file y plantilla de issue con variante recomendada. |
| 2026-11-14 | #4 (M0-03) | Marca `docs/adr/` como vigente y enlaza el índice y la plantilla de ADRs. |
| 2026-11-14 | #5 (M0-04) | Añade la protección de ramas con rulesets, el repositorio público con licencia MIT y los scripts de etiquetas y protección. |
| 2026-11-14 | #6 (M0-05) | Define los required checks `lint`, `typecheck`, `test` y `build`. |
| 2026-11-18 | Pivote a escritorio | Reescritura completa: aplicación Windows, SQLite local, sin auth ni servicios cloud; áreas `desktop`, `persistence` y `packaging`; hitos M0–M5 de escritorio; 46 labels; subagentes sin modelo fijo. |
| 2026-11-21 | `task-local-subagent-routing` | Hace obligatorios `task-architect`, `tdd-ddd-architect` y `ui-ux-designer` en tareas de código, limita la proporcionalidad al coste a tareas documentales y revisiones opcionales, añade el bloque `agents` al task file y documenta la decisión en el ADR 0024. |
| 2026-12-01 | `task-local-process-proporcional` | Sustituye el ceremonial uniforme por un proceso proporcional al riesgo (ADR 0037): puertas por disparador, presupuesto de artefactos, E2E afectado por issue y completo por lote, regla de troceo de issues y registro de duración e invocaciones. Mantiene la implementación delegada y la QA única. |

Las issues #1–#48 citadas en este historial se eliminaron durante el pivote; se
conservan aquí como referencia histórica y sus números no se reutilizan.
