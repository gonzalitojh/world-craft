import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const source = readFileSync(
  new URL('../../../src/renderer/hooks/use-map-viewer.ts', import.meta.url),
  'utf8',
);

describe('logs del visor de mapas', () => {
  it('no vuelca objetos de error, stacks ni rutas locales en consola', () => {
    const calls = source
      .split(/\r?\n/)
      .filter((line) => line.includes('console.error('));

    expect(calls.length).toBeGreaterThan(0);

    for (const call of calls) {
      // Solo se admite un mensaje literal con un código estable.
      expect(call.trim()).toMatch(/^console\.error\('[^']+'\);$/);
    }
  });
});
