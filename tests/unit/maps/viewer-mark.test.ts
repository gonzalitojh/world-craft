import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const components = readFileSync(
  new URL('../../../src/renderer/styles/components.css', import.meta.url),
  'utf8',
);

function block(selector: string): string {
  const pattern = new RegExp(
    `${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`,
    'm',
  );

  return pattern.exec(components)?.[1] ?? '';
}

describe('marca procedural de mapa', () => {
  it('el modificador ancho usa 16:9 y no altera el sello 1:1 de mundo', () => {
    const wide = block('.wc-world-mark--wide');
    const base = block('.wc-world-mark');

    expect(wide).toMatch(/inline-size:\s*100%/);
    expect(wide).toMatch(/block-size:\s*auto/);
    expect(wide).toMatch(/aspect-ratio:\s*16\s*\/\s*9/);
    expect(wide).toMatch(/border-radius:\s*0/);

    expect(base).toMatch(/inline-size:\s*4\.5rem/);
    expect(base).toMatch(/block-size:\s*4\.5rem/);
    expect(base).not.toMatch(/aspect-ratio/);
  });
});
