# ADR 0037 — Proceso proporcional al riesgo y presupuesto de artefactos

- **Estado:** aceptado e implementado (tarea local `process-proporcional`)
- **Fecha de la decisión:** 2026-12-01
- **Fecha del documento:** 2026-12-01
- **Issue:** — (tarea local `tasks/task-local-process-proporcional.json`)
- **Decisiones del registro:** D-061
- **Decisores:** usuario / agentes
- **Supersede:** — (revisa los puntos 2 y 3 del ADR 0024; mantiene la
  implementación delegada y el registro verificable)
- **Relacionados:** ADR 0024, ADR 0010, ADR 0025,
  [`docs/proceso-sdd.md`](../proceso-sdd.md),
  [`docs/agentes.md`](../agentes.md),
  [`docs/variantes-modelo.md`](../variantes-modelo.md),
  [`docs/calidad/plan-de-pruebas.md`](../calidad/plan-de-pruebas.md)

## Contexto

El 21/11/2026 el ADR 0024 hizo obligatorias la planificación, la implementación
delegada y el diseño de UI en toda tarea de código. La regla corrigió omisiones
reales, pero con el tiempo el flujo se volvió uniforme y caro:

- Cada issue de código arranca hasta siete agentes en frío (`sdd-master`,
  `task-architect`, `ui-ux-designer`, `tdd-ddd-architect`, `qa-reviewer`,
  `security-champion`, `documentation-sync` y `publisher`). Cada uno recarga su
  prompt, `AGENTS.md`, el task file y el diff.
- El plan dejó de ser un resumen y se convirtió en un documento de diseño dentro
  del task file: las tareas #62–#76 tenían planes de 1–3 KB; las #125–#133, de
  11–47 KB. El task file de #130 llegó a 72,5 KB y se releía en cada puerta.
- La Definition of Done era idéntica para todo: la suite E2E completa (25 specs,
  ~16.000 líneas, un worker, fuera de la CI del PR) se ejecutaba antes de cada
  `review`. La tarea #155 registra varias ejecuciones completas y dos flakes
  ajenos que bloquearon la revisión.
- La seguridad se revisaba también en cambios de renderer puro, y el checklist
  de QA duplicaba el de seguridad.
- Las issues eran epopeyas: #154 tuvo fases F1–F8 y actualizó ocho documentos;
  #155, F1–F7 y cinco decisiones.
- Faltaban pasos mecánicos: `prettier` llegó como commit posterior en #114,
  #153, #154 y #155, añadiendo una ronda extra a cada tarea.

El resultado es que el usuario resolvía una o dos issues al día, con un coste
creciente en su perfil de OpenCode. El problema no era una puerta concreta, sino
aplicar el mismo ceremonial a un cambio de CSS que a una migración de datos.

## Decisión

1. **Presupuesto de artefactos.** El `plan` del task file no pasa de una página
   (~4.000 caracteres): alcance, archivos, pasos, riesgos, pruebas e impacto
   documental. `validation`, `qa` y `security` resumen en ocho líneas cada uno;
   `agents.notes`, en ocho. El task file completo se mantiene por debajo de
   15 KB. Los informes largos van al PR, no al task file.
2. **Puertas por disparador.** `tdd-ddd-architect` implementa todo cambio de
   código y `qa-reviewer` lo revisa en una sola pasada. `task-architect`,
   `ui-ux-designer`, `security-champion` y `documentation-sync` se invocan solo
   cuando se cumple su disparador:
   - `task-architect`: módulo nuevo, IPC, esquema o migración, dependencia,
     decisión abierta o varios módulos. En el resto, plan de una página del
     maestro con el motivo en `agents.planning`.
   - `ui-ux-designer`: siempre que haya UI; contrato completo solo para
     pantallas, componentes o tokens nuevos; revisión del resultado en
     modificaciones de lo existente.
   - `security-champion`: diff en `src/main`, `src/preload`, `src/shared`, IPC,
     CSP, dependencias, SQLite/migraciones, archivos, export/import, subidas o
     actualizaciones. En renderer puro, escaneo de secretos en QA y
     `security: no aplica` con motivo.
   - `documentation-sync`: ADR, arquitectura, persistencia, proceso o agentes.
     Si solo cambian manual y changelog, edición mínima del implementador.
3. **Pruebas proporcionales.** Cada issue ejecuta typecheck, lint, formato,
   unitarios, componentes, integración y el spec E2E del flujo afectado. La
   suite E2E completa se ejecuta una vez por lote antes de fusionar en `dev`.
   La matriz de 1024/1280/1600, Claro/Oscuro y axe vive en los specs y no se
   repite a mano si el spec cubre la pantalla. Un spec inestable se cuarentena
   con su issue y no bloquea tareas ajenas.
4. **Troceo de issues.** Antes de adoptar una issue se trocea si cumple algún
   disparador: más de dos `area:`, más de un flujo E2E, más de seis archivos de
   producción, más de 300 líneas de diff de producción, más de una migración o
   canal IPC, más de ocho criterios de aceptación o más de una sesión estimada.
   `size: l` y `size: xl` requieren plan de troceo; se adopta primero la
   rebanada de menor riesgo.
5. **Sin repetir comprobaciones.** El implementador ejecuta y registra las
   pruebas; QA revisa el diff y la evidencia. QA y seguridad se lanzan en
   paralelo cuando ambas aplican; la documentación se prepara en cuanto el
   código está congelado.
6. **Medición.** Durante las próximas diez tareas se anota en `validation.notes`
   la duración aproximada y el número de agentes invocados, para revisar el
   modelo con datos.

Se mantienen sin cambios la implementación delegada, la QA obligatoria en todo
código, el registro en `agents`, la preservación de datos, la seguridad de
Electron, el manual cuando el cambio es visible, el local-first y las PR contra
`dev`.

## Alternativas consideradas

| Alternativa | Motivo del descarte |
|---|---|
| Mantener el ADR 0024 sin cambios | El coste y el tiempo ya son el problema principal; el propio ADR 0024 preveía revisar las invocaciones innecesarias. |
| Eliminar el proceso y dejar libertad total | Perdería la trazabilidad de issue, task file, QA y seguridad que ya evitó omisiones (#69, #76). |
| Trocear issues sin tocar las puertas | Reduce el tamaño, pero cada rebanada seguiría pagando siete arranques en frío y el E2E completo. |
| Pasar el E2E completo a la CI de cada PR | Añade minutos de espera por PR y no cubre lo que ya no se ejecuta en local; el lote es el punto natural de integración. |
| Suprimir la seguridad en renderer | El escaneo de secretos sigue en QA; la revisión profunda se reserva a la superficie sensible. |
| Bajar siempre la variante a `low` | Cambiar de variante o modelo a mitad de sesión invalida la caché; el ahorro real está en invocar menos y leer menos. |

## Consecuencias

### Positivas

- Menos agentes por issue: de siete arranques en frío a tres o cuatro en la
  mayoría de los cambios.
- Task files de una página, legibles por humanos y por agentes, sin releer
  documentos de diseño de 50 KB.
- El E2E local baja de la suite completa a uno o dos specs; la suite completa
  sigue existiendo antes de integrar.
- Menos vueltas por formato y menos duplicación entre QA y seguridad.
- Las issues pequeñas permiten revisar y publicar varias por día.

### Negativas y riesgos

- Menos contexto de planificación en cambios pequeños; se mitiga con criterios
  de aceptación cerrados y el registro del motivo.
- El E2E completo por lote detecta una regresión más tarde que por issue; se
  mitiga ejecutándolo antes de cada fusión y manteniendo los specs afectados en
  cada issue.
- El troceo añade trabajo de adopción; se compensa con sesiones más cortas y
  revisiones más simples.
- La medición es manual y puede quedar incompleta; se revisa a las diez tareas.

### Impacto transversal

| Dimensión | Impacto |
|---|---|
| Ventana y escritorio | Sin cambios: 1024/1280/1600 siguen siendo obligatorios en el spec E2E afectado. |
| Temas (Claro/Oscuro) | Sin cambios: la matriz se prueba en los specs, no se repite a mano. |
| Accesibilidad | Sin cambios: axe, teclado, foco y `prefers-reduced-motion` siguen en la puerta de UI/QA. |
| Seguridad y privacidad | La revisión profunda se concentra donde hay superficie sensible; el escaneo de secretos sigue en todo cambio. |
| Datos y preservación | Sin cambios: migraciones, copias, restauración y export/import mantienen sus pruebas. |
| Coste | Menos invocaciones, menos tokens de contexto y menos tiempo por issue. |
| Portabilidad de datos | Sin cambios. |

## Riesgos y mitigación

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Un cambio pequeño con superficie sensible evita `security-champion` | Baja | Alto | La lista de disparadores incluye `src/main`, `src/preload`, `src/shared`, IPC, deps, datos y archivos; QA verifica que no se relajó el aislamiento. |
| Un plan de una página omite una decisión | Media | Medio | Si hay decisión abierta, el disparador obliga a `task-architect` y el plan la devuelve como pregunta bloqueante. |
| El E2E del lote se retrasa y acumula regresiones | Media | Medio | Se ejecuta antes de cada fusión; los specs afectados siguen en cada issue y los flakes se cuarentenan con issue. |
| El troceo fragmenta una funcionalidad | Media | Bajo | Cada rebanada entrega valor vertical y se adopta en orden de riesgo; las dependencias se declaran en la issue. |
| La medición no se hace | Alta | Bajo | Se anota en `validation.notes`; a las diez tareas se revisa con el usuario. |

## Plan de revisión

Se revisa tras diez tareas o si aparece una regresión atribuible a una puerta
omitida. Si el tiempo o el coste no bajan, se ajustan los disparadores o el
presupuesto con un ADR nuevo. Si aparece un fallo de calidad por falta de
contexto, se refuerza el disparador correspondiente, no se vuelve al ceremonial
uniforme.

## Referencias

- Tarea local `tasks/task-local-process-proporcional.json`.
- [`AGENTS.md`](../../AGENTS.md), reglas 9, 10 y 20, Definition of Ready y Done.
- [`docs/proceso-sdd.md`](../proceso-sdd.md), secciones 3.2, 4.5 y 6.2.
- [`docs/agentes.md`](../agentes.md), responsabilidades e invocación.
- [`docs/variantes-modelo.md`](../variantes-modelo.md), sección 6.
- [`docs/calidad/plan-de-pruebas.md`](../calidad/plan-de-pruebas.md), sección 2.1.
- ADR 0024, ADR 0010 y ADR 0025.
- Historial de git: #130 (task file de 72,5 KB), #154 (fases F1–F8), #155 (suite
  E2E completa repetida y flakes), #114, #153, #154 y #155 (commits de formato).
