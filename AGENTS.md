# Reglas Globales del Proyecto

## 1. Flujo de trabajo con GitHub Issues
- Toda tarea parte de una **Issue de GitHub** existente.
- **No generar archivos de documentación** (ni `.md` ni ADRs) en el repositorio salvo que se pida explícitamente en la issue. Las decisiones técnicas y el contexto viven en la descripción y comentarios de la propia issue.
- **Alcance acotado:** Cada issue debe ser pequeña y atómica (idealmente **1 o 2 archivos** modificados). Si al implementar una issue detectas que requiere tocar muchos archivos o abrir otra línea de trabajo, detente e infórmalo antes de expandir el alcance.

## 2. Reglas de Git y Ramas
- Trabaja **siempre en local sobre la rama `dev`**.
- Antes de empezar una issue, comprueba con `git status` y `git branch --show-current` que estás en `dev` y actualizado (`git pull --ff-only origin dev` si procede).
- **Nunca hagas `push` ni PR contra `main`** (las PRs de `dev` a `main` las crea el usuario manualmente en GitHub).
- **Nunca hagas `git push` sin preguntar antes al usuario**, y cuando se apruebe, hazlo únicamente contra `dev` (`git push origin dev`).

## 3. Estándares de Calidad de Código
- **Claridad y simplicidad:** Código legible, nombres descriptivos, funciones pequeñas con una única responsabilidad y sin sobreingeniería.
- **Consistencia:** Respeta estrictamente la arquitectura, convenciones, tipado, linters y patrones ya existentes en el proyecto.
- **Manejo de errores:** Valida entradas en los límites del sistema y evita silenciar errores.
- **Verificación obligatoria:** Ninguna issue se da por terminada sin haber ejecutado linters, typecheck y tests relevantes en local y comprobado que pasan.

## 4. Validación, revisión e iteración
- **Reparto de la verificación:** QA focaliza por issue (typecheck necesario, tests del módulo tocado, linter de archivos tocados y criterios de aceptación); el code-reviewer revisa solo el diff y los contratos/tipos directamente referenciados.
- **Validación completa aparte:** build, suite E2E y empaquetado se ejecutan en el paso final de bloque/PR (cuando el usuario lo pida o se cierre el bloque) o en CI, no en cada vuelta.
- **Tope de 2 ciclos de corrección** por issue; si persiste un bloqueante, se escala al usuario.
- **No ampliar alcance** durante la revisión: lo que no esté en el diff se reporta como observación/nit, no como bloqueante.
- **Los nits no bloquean:** sin hallazgos bloqueantes, el estado es aprobado aunque haya sugerencias menores.
