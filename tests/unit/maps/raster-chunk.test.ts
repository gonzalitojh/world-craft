/**
 * Prueba de composición del chunk raster (#190).
 *
 * Recorre el grafo real de imports de runtime desde la página raster con el
 * compilador de TypeScript ya presente en el proyecto (sin añadir esbuild ni
 * otras dependencias). Falla si MapLibre, Terra Draw o su adaptador entran en
 * el chunk del editor raster.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const ENTRY = path.join(ROOT, 'src/renderer/pages/map-editor-raster-page.tsx');
const FORBIDDEN = [
  'maplibre-gl',
  'terra-draw',
  'terra-draw-maplibre-gl-adapter',
] as const;

function isForbidden(specifier: string): boolean {
  return FORBIDDEN.some(
    (module) => specifier === module || specifier.startsWith(`${module}/`),
  );
}

function resolveModule(fromFile: string, specifier: string): string | null {
  let base: string;

  if (specifier.startsWith('@/')) {
    base = path.join(ROOT, 'src', specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return path.resolve(candidate);
    }
  }

  return null;
}

function runtimeSpecifiers(filePath: string): readonly string[] {
  const source = readFileSync(filePath, 'utf8');
  const file = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];

  const add = (node: ts.ImportDeclaration | ts.ExportDeclaration): void => {
    if (node.moduleSpecifier === undefined) {
      return;
    }

    if (!ts.isStringLiteral(node.moduleSpecifier)) {
      return;
    }

    const isTypeOnly =
      ts.isImportDeclaration(node) &&
      node.importClause !== undefined &&
      node.importClause.isTypeOnly;

    if (isTypeOnly) {
      return;
    }

    if (
      ts.isImportDeclaration(node) &&
      node.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.length > 0 &&
      node.importClause.name === undefined &&
      node.importClause.namedBindings.elements.every(
        (element) => element.isTypeOnly,
      )
    ) {
      return;
    }

    if (ts.isExportDeclaration(node) && node.isTypeOnly) {
      return;
    }

    specifiers.push(node.moduleSpecifier.text);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node);
    }

    // `import('./x')` también crea un chunk de runtime.
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const argument = node.arguments[0];

      if (argument !== undefined && ts.isStringLiteral(argument)) {
        specifiers.push(argument.text);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(file);

  return specifiers;
}

/** Grafo de módulos de runtime alcanzable desde la entrada. */
function collectGraph(entry: string): {
  readonly visited: ReadonlySet<string>;
  readonly forbidden: readonly string[];
} {
  const visited = new Set<string>();
  const forbidden = new Set<string>();
  const queue = [entry];

  while (queue.length > 0) {
    const current = queue.pop() as string;

    if (visited.has(current)) {
      continue;
    }

    visited.add(current);

    for (const specifier of runtimeSpecifiers(current)) {
      if (isForbidden(specifier)) {
        forbidden.add(specifier);
        continue;
      }

      const resolved = resolveModule(current, specifier);

      if (resolved !== null) {
        queue.push(resolved);
      }
    }
  }

  return { visited, forbidden: [...forbidden] };
}

function relative(filePath: string): string {
  return path.relative(ROOT, filePath).split(path.sep).join('/');
}

describe('composición del editor raster', () => {
  it('el grafo de la página raster no importa MapLibre, Terra Draw ni su adaptador', () => {
    const { visited, forbidden } = collectGraph(ENTRY);

    expect(forbidden).toEqual([]);
    expect(visited.size).toBeGreaterThan(5);
  });

  it('el chunk raster se compone de sus módulos propios sin el editor vectorial', () => {
    const { visited } = collectGraph(ENTRY);
    const files = [...visited].map(relative);

    expect(files).toContain('src/renderer/pages/map-editor-raster-page.tsx');
    expect(files).toContain('src/renderer/pages/map-editor-raster-view.tsx');
    expect(files).toContain('src/renderer/raster/camera.ts');
    expect(files).toContain('src/renderer/raster/use-raster-viewport.ts');
    expect(files).toContain('src/renderer/raster/webgl2-renderer.ts');
    expect(files).not.toContain('src/renderer/pages/map-editor-page.tsx');
    // Del dominio `maps` solo sobreviven las utilidades compartidas con el raster.
    const sharedMapModules = files.filter((file) =>
      file.startsWith('src/renderer/maps/'),
    );
    expect(sharedMapModules.sort()).toEqual([
      'src/renderer/maps/editor/autosave.ts',
      'src/renderer/maps/editor/measure.ts',
      'src/renderer/maps/editor/projection.ts',
      'src/renderer/maps/editor/scale-bar.ts',
    ]);
  });
});
