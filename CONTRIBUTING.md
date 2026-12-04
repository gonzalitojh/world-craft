# Contribuir a World Craft

Este documento resume cómo se trabaja en el repositorio. Las reglas
obligatorias están en [`AGENTS.md`](AGENTS.md); si hay discrepancia, manda
`AGENTS.md`.

## Issue-first

- Toda funcionalidad, corrección o decisión nace de una issue.
- Cada issue usa una plantilla de `.github/ISSUE_TEMPLATE/` e incluye contexto,
  alcance, decisiones técnicas y criterios de aceptación verificables.
- Si falta una decisión, el trabajo se detiene hasta que se resuelva en la
  propia issue.

## Ramas

Se trabaja siempre en local sobre la rama `dev`.

- `main`: versión estable. Solo la promueve el propietario cuando corresponde.
- `dev`: rama de integración.

Nunca se trabaja ni se hace push directo sobre `main`.

## Commits

Se usa [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` funcionalidad nueva.
- `fix:` corrección de un error.
- `docs:` documentación.
- `chore:` mantenimiento, configuración o dependencias.
- `refactor:` reestructuración sin cambio funcional.
- `test:` pruebas.
- `style:` formato sin cambio de comportamiento.
- `content:` contenido editorial, plantillas o datos.

Ejemplo: `chore: actualizar la configuración de agentes`.

## Datos y migraciones

- El esquema vive con el código de persistencia (`src/main/db/schema/`) y las
  migraciones se versionan en `drizzle/`; la cadena es única y lineal.
- **Nunca se edita una migración aplicada.** Se corrige con otra migración hacia
  delante; el checksum SHA-256 detecta cualquier cambio.
- Las migraciones se generan con `pnpm db:generate` y se validan con
  `pnpm db:check`. La aplicación las aplica con un runner propio en una
  transacción, no con `drizzle-kit migrate` ni `drizzle-kit push`.
- Toda migración que pueda afectar a datos existentes crea antes una copia de
  seguridad verificable, se prueba sobre una base temporal y se ejecuta en una
  transacción.
- Las migraciones documentan su reversión o rollback en `drizzle/rollback/` y se
  prueban en la CI.
- Los datos de usuario viven en `app.getPath('userData')`, nunca en el
  repositorio ni en la carpeta de instalación.
- Las operaciones destructivas exigen confirmación explícita y dejan una copia
  recuperable.
- Un cambio de modelo incluye pruebas de migración, preservación y
  exportación/importación portable.

## Pull Requests

- **Siempre contra `dev`**, nunca contra `main`.
- Se rellena `.github/pull_request_template.md`.
- **No se usan keywords de cierre** (`Closes #N`, `Fixes #N`): la issue se cierra
  al fusionar la PR, no al crearla.
- El trabajo termina en local sobre `dev`; el push solo se hace tras una
  petición explícita del usuario.
- La PR incluye resumen, cambios y pruebas ejecutadas.
- Solo el propietario promueve `dev` a `main` cuando la versión es estable.

## Changelog

- [`CHANGELOG.md`](CHANGELOG.md) sigue Keep a Changelog y Semantic Versioning.
  Cada PR con un cambio relevante añade su entrada en «Sin publicar», dentro de
  `Añadido`, `Cambiado`, `Obsoleto`, `Eliminado`, `Corregido` o `Seguridad`.
- No se generan archivos de documentación ni ADRs en el repositorio salvo que
  una issue lo pida explícitamente: el contexto y las decisiones viven en la
  issue.

## Calidad y Definition of Done

Antes de dar una tarea por terminada se comprueba la Definition of Done de
[`AGENTS.md`](AGENTS.md):

- Criterios de aceptación cumplidos.
- Typecheck, lint, tests y build en verde.
- QA superada.
- Ventana comprobada a 1024, 1280 y 1600 px, sin scroll horizontal de página, si
  hay UI.
- Los dos temas (Claro y Oscuro) con contraste AA, si hay UI.
- Accesibilidad: teclado, foco visible, axe sin errores críticos y
  `prefers-reduced-motion`.
- Datos preservados: migración, reinicio y actualización no borran nada.
- Seguridad Electron revisada: aislamiento, IPC validado y CSP.
- Sin archivos de documentación ni ADRs creados salvo petición expresa.

## Comandos de calidad

Requisitos: Node 22 LTS y pnpm vía Corepack (`corepack enable`). La primera vez,
instala las dependencias con `pnpm install`.

```bash
pnpm dev              # ventana de Electron en desarrollo
pnpm build            # compila main, preload y renderer en out/
pnpm start            # previsualiza el build de producción
pnpm verify:build     # valida artefactos, CSP, migraciones y externalización
pnpm verify:native    # comprueba better-sqlite3 y sharp en Node y Electron
pnpm dist:dir         # carpeta desempaquetada en release/ (Windows)
pnpm dist             # instalador NSIS en release/ (Windows)
pnpm package:checksums # genera SHA256SUMS
pnpm verify:package   # valida asar, binarios nativos, licencias y manifiestos
pnpm clean            # borra out/ y otros artefactos locales
pnpm db:generate      # genera una migración
pnpm db:check         # valida el journal y las instantáneas
pnpm lint
pnpm typecheck
pnpm test             # unitarias + componentes + integración
pnpm test:unit
pnpm test:components
pnpm test:integration
pnpm test:e2e         # compila y abre la app real con Playwright Electron (Windows)
pnpm format:check
```

`pnpm build` escribe `out/main/index.cjs`, `out/preload/index.cjs` y
`out/renderer/index.html`, y copia `drizzle/` a `out/main/drizzle`; **no genera
un instalador**. `pnpm start` compila y abre el build de producción (se puede
omitir la compilación con `--skipBuild`). `pnpm test:e2e` compila antes y abre
la aplicación real con Playwright Electron en Windows usando un `userData`
temporal en `os.tmpdir()`: no toca los datos del usuario y no se ejecuta en la
CI de cada PR. La suite completa se ejecuta en local antes de fusionar en `dev`.

- `lint`, `typecheck`, `test` y `build` son **required checks**: una PR no se
  fusiona si fallan. `build` ejecuta `pnpm db:check`, `pnpm build` y
  `pnpm verify:build`.
- El job `package` (`verify:native`, `dist`, `verify:build`,
  `package:checksums` y `verify:package --installer`) corre en `windows-latest`,
  **no es required hasta M5**, no publica y no sube artefactos.
- `pnpm verify:native` se ejecuta en el job `package`; también se puede lanzar a
  mano antes de tocar módulos nativos.
- `gitleaks` y `audit` también se ejecutan en la CI, sin bloquear; se revisan en
  la puerta de seguridad.
- La caché de pnpm la gestiona `.github/actions/setup`; los límites gratuitos y
  la build de Windows de M5 se documentan en el workflow de CI.
- En PowerShell, si la política de ejecución bloquea `pnpm.ps1`, usa `pnpm.cmd`
  (por ejemplo `pnpm.cmd typecheck`).
- Para corregir el formato: `pnpm format`. En Windows, `format:check` puede fallar
  por finales de línea CRLF de archivos antiguos; comprueba solo los archivos que
  has tocado.

## Empaquetado local

- Los comandos `dist:dir`, `dist`, `package:checksums` y `verify:package` son
  **Windows-only**, escriben en `release/` y usan `--publish never`. `release/`
  está ignorada por git: no se añade al repositorio ni a la PR.
- **No se publica ni se sube nada sin una petición explícita del usuario.** El
  modo por defecto es local: rama, commit y diff. El instalador generado no se
  adjunta a la PR ni se publica desde una tarea normal.
- La instalación real se prueba a mano con
  `scripts/verify-install.ps1 -AcceptInstallTest`; instala, actualiza y
  desinstala en la máquina y compara hashes de `userData`.
- El job `package` de la CI no recibe `GH_TOKEN`, no publica y no sube
  artefactos. La release completa se hace en M5.
- La versión debe coincidir entre `package.json`, `APP_VERSION`, `latest.yml` y
  `ProductVersion`; el test de identidad lo comprueba.
- El instalador se distribuye sin firma. No se añaden certificados de prueba ni
  claves al repositorio.

## Dependencias

- El renderer y el preload se compilan con Vite; React y las herramientas de
  build viven en `devDependencies`.
- Una dependencia que el proceso principal necesite en tiempo de ejecución y no
  se pueda empaquetar (por ejemplo, un módulo nativo) va en `dependencies` y se
  justifica con tamaño, licencia, mantenimiento, seguridad y alternativa
  gratuita.
- `better-sqlite3` se fija en una versión con Node-API y prebuild compartido
  entre Node y Electron; no se añade `electron-rebuild` salvo contingencia
  justificada. `pnpm verify:native` comprueba ambos runtimes.
- No se duplica funcionalidad ya disponible en el stack ni se añaden librerías
  propietarias o con licencias incompatibles.
- El lockfile se versiona y cualquier cambio de dependencias explica el motivo
  en la PR.

## Seguridad y coste

- Prohibido incluir secretos, tokens, contraseñas, correos reales o URLs
  privadas. Los `.env*` no se versionan.
- El renderer no accede a Node, al sistema de archivos ni a SQLite; todo pasa por
  la API tipada del preload.
- Todo canal IPC está en una allowlist y valida la entrada con Zod en el proceso
  principal.
- La capa `src/main/db/` no importa Electron: recibe rutas ya resueltas y se
  prueba sin el runtime de escritorio.
- No se carga contenido remoto en la ventana y la CSP es estricta en producción.
- No se añaden servicios de pago ni dependencias injustificadas: el coste
  objetivo es 0 €/mes.
- Las vulnerabilidades se reportan de forma privada según
  [`SECURITY.md`](SECURITY.md).

### Invariantes de seguridad que no se relajan

- `contextIsolation`, `sandbox`, `nodeIntegration: false` y `webSecurity: true`
  en todas las ventanas; el renderer nunca recibe Node ni `ipcRenderer`.
- El preload solo expone funciones concretas del contrato de
  `src/shared/contracts/`; nunca un `invoke` genérico.
- CSP estricta en producción, sin `unsafe-eval` ni `unsafe-inline`; en
  desarrollo solo se permite loopback para Vite y su recarga en caliente.
- Nada de contenido remoto: se bloquean navegación, ventanas nuevas, webviews,
  descargas y peticiones HTTP(S)/WS remotas.
- `pnpm verify:build` debe seguir en verde: comprueba los artefactos, la CSP y
  la ausencia de URLs remotas.

## Comandos básicos

```bash
git fetch origin --prune
git checkout dev
git pull --ff-only origin dev
git status --short
git diff
git add <archivo1> <archivo2>
git commit -m "chore: descripción breve"
```

Nunca se usa `git add .`: se añaden rutas explícitas. El push y la PR se hacen
solo tras una petición explícita de publicación.
