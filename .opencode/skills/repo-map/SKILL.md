---
name: Repo Map
description: Consulta rápida del proceso SDD de World Craft (puertas, estados, esquema de task files, labels, hitos y publicación local-first) sin abrir docs/proceso-sdd.md completo. Úsala antes de adoptar una issue, cambiar un estado, crear o actualizar un task file, tocar labels o preparar una publicación.
---

# Proceso SDD de World Craft (consulta rápida)

Fuente canónica: `docs/proceso-sdd.md` y `AGENTS.md`. Esta skill resume lo que
se usa a diario; si hay discrepancia, mandan los documentos canónicos.

## 1. Flujo

```text
Issue (ai + status: todo + variant: *)
  → adopción (tamaño incluido) y task file
  → plan (si hay disparador; si no, una página)
  → implementación (+ UI si hay)
  → QA
  → seguridad solo si hay superficie sensible
  → documentación de lo que aplique
  → publisher local (review, sin PR)
  → revisión del usuario
  → E2E completo del lote
  → publicación explícita → PR a dev → merge → done
```

`review` = commit local sin PR. `published` = PR creada. No existe `done`
local. Una issue que no cabe en una sesión se trocea antes de adoptarla.

## 2. Puertas y responsable

| Transición | Responsable |
|---|---|
| Issue → adopción | `sdd-master` (labels, tamaño y task file `created`) |
| `created` → `planned` | `task-architect` si hay disparador; si no, plan de una página del maestro |
| `planned` → `implemented` | `tdd-ddd-architect` (siempre) + `ui-ux-designer` (si hay UI) |
| `implemented` → `validated` | `qa-reviewer` en una pasada, o checklist documental |
| `validated` → `security-cleared` | `security-champion` solo si hay superficie sensible; si no, escaneo de QA |
| `security-cleared` → `documented` | `documentation-sync` si hay ADR, arquitectura o proceso; si no, edición mínima |
| `documented` → `review` | `publisher` en modo `preparar` |
| `review` → `published` | `publisher` en modo `publicar`, con confirmación |

Disparadores en tareas de código:

- `tdd-ddd-architect` implementa **todo** el código; `qa-reviewer` revisa **todo**
  cambio de código, una vez.
- `task-architect`: módulo nuevo, IPC, esquema o migración, dependencia,
  decisión abierta o varios módulos.
- `security-champion`: diff en `src/main`, `src/preload`, `src/shared`, IPC, CSP,
  dependencias, SQLite/migraciones, archivos, export/import, subidas o updater.
- `documentation-sync`: ADR, arquitectura, persistencia, proceso o agentes.
- `ui-ux-designer`: siempre que haya UI; contrato completo solo para pantallas,
  componentes o tokens nuevos.
- Cada `no aplica` lleva su motivo en `agents.notes`. Una puerta obligatoria sin
  registro se considera no superada.

**Tareas documentales o de proceso** (solo `.md`, `.json` de `tasks/`,
`opencode.jsonc`, `.opencode/`): sin subagentes; QA, seguridad y documentación
se resuelven con la sección 8 de esta skill y el informe se registra en el task
file.

## 3. Estados y labels

| Estado del task file | Label de la issue |
|---|---|
| `created`, `planned` | `status: todo` |
| `implemented`, `validated`, `security-cleared`, `documented` | `status: in-progress` |
| `review`, `published` | `status: needs-review` |
| `blocked` | `status: blocked` |
| — | `status: done` (solo tras merge) |

Exactamente un `status: *`, un `type: *`, un `priority: *`, un `size: *` y un
`variant: *`; al menos un `area: *`; un hito. Labels de tipo: `feature`, `bug`,
`chore`, `docs`, `design`, `testing`, `refactor`, `content`. Prioridad `p0`–`p3`;
tamaño `s`/`m`/`l`/`xl`. Hitos: `M0`, `M1`, `M1.5`, `M2`–`M5` y
`Backlog`. Bandera `needs-decision`: no es estado; bloquea la adopción.

## 4. Esquema del task file

`tasks/task-issue-<N>.json` o `tasks/task-local-<slug>.json`. Campos:
`title`, `description`, `status`, `model_variant`, `issue` (`number`, `url`,
`title`), `acceptance_criteria[]`, `definition_of_done[]`, `plan`,
`validation` (`result`, `date`, `notes`), `agents` (`planning`,
`implementation`, `ui`, `qa`, `security`, `documentation`, `publisher`,
`notes`), `qa` (`result`, `notes`), `security` (`result`, `findings[]`,
`notes`), `documentation` (`adr`, `manual`, `changelog`, `agents`). Bloque
`pr` (`number`, `url`, `title`, `branch`, `commit`) **solo tras publicar**. No
se eliminan campos desconocidos ni historial. `documentation.manual` = ruta,
`pendiente` o `no aplica`. En `agents`, cada puerta lleva el agente usado,
`pendiente` o `no aplica` con el motivo en `notes`.

Presupuesto: `plan` ≤ ~4.000 caracteres (una página); `validation.notes`,
`qa.notes` y `security.notes` ≤ 1.200 caracteres cada uno; `agents.notes` ≤ 800;
task file ≤ 15 KB. Los informes largos van al PR, no al task file.

## 5. Variantes

`variant: default` (simple), `low` (mecánico o totalmente especificado),
`high` (implementación y revisión estándar), `max` (ambiguo, seguridad o datos).
Se copia en `model_variant`. Los subagentes heredan el modelo y la variante de
la sesión; no llevan `model:` fijado en el frontmatter (`docs/variantes-modelo.md`,
sección 5).

## 6. Publicación local-first

- **Preparar**: rama `<tipo>/issue-<N>-<slug>` desde `origin/dev`, task file a
  `review`, `git add` con rutas explícitas (nunca `git add .`), commit
  convencional, reporte de diff y comandos. Sin push ni PR.
- **Publicar**: solo con «publica», «sube» o «abre la PR» explícito. Push de la
  rama, `gh pr create --base dev`, sin keywords de cierre, bloque `pr`,
  estado `published`.
- **E2E**: el spec afectado en cada issue; la suite completa una vez por lote,
  antes de fusionar en `dev`, con la evidencia en el task file que abre el lote.
- Prohibido: PR o push a `main`, force push a `dev`/`main`, secretos,
  `git add .`.

## 7. Task file en `review`: qué registrar

- `status: review`, `validation`, `agents`, `qa`, `security` y `documentation`.
- `agents.*`: agente invocado en cada puerta; `no aplica` solo con motivo.
- `qa.notes`: qué se comprobó y con qué resultado, con las rutas revisadas.
- `security.notes`: escaneo de secretos (patrones HIGH) y resultado.
- `documentation.*`: qué documento se actualizó y por qué.

## 8. Checklist documental

1. `Get-ChildItem tasks/task-*.json | % { Get-Content -Raw $_.FullName | ConvertFrom-Json | Out-Null }`
2. Enlaces Markdown locales resueltos (`docs/...`, `.opencode/...`).
3. Fences impares y `git diff --check`.
4. Estados, labels, hitos y rutas citadas literalmente coherentes entre
   `AGENTS.md`, `docs/proceso-sdd.md` y `.opencode/`.
5. Sin secretos ni correos reales en el diff.
6. Si el cambio es solo documental, `documentation.manual: "no aplica"` con
   justificación en `validation.notes`.
7. El task file respeta el presupuesto: plan de una página, notas de ocho
   líneas y archivo por debajo de 15 KB.
