/**
 * Saneado de SVG y normalización de metadatos del catálogo de mapas.
 *
 * Son pruebas puras: no tocan base de datos ni disco. Comprueban que el
 * escáner acepta dibujo inofensivo y rechaza scripts, manejadores de eventos,
 * entidades ofuscadas y cualquier referencia externa antes de rasterizar.
 */
import { describe, expect, it } from 'vitest';

import {
  MapAssetInputError,
  normalizeMapAssetName,
  normalizeMapAssetPivot,
  sanitizeSvg,
} from '@/main/map-assets/service';

const ROOT = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">';

function svg(content: string): string {
  return `${ROOT}${content}</svg>`;
}

function expectCode(operation: () => unknown, code: string): void {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(MapAssetInputError);
    expect(error).toMatchObject({ code });

    return;
  }

  throw new Error(`Se esperaba MapAssetInputError ${code}.`);
}

describe('sanitizeSvg', () => {
  it('acepta dibujo inofensivo con gradientes y referencias internas', () => {
    const content = svg(
      `<defs><linearGradient id="mar"><stop offset="0" stop-color="#123" /></linearGradient></defs>
       <rect width="16" height="16" fill="url(#mar)" />
       <use href="#mar" />`,
    );

    expect(sanitizeSvg(content)).toContain('<rect');
  });

  it('elimina comentarios antes de validar', () => {
    expect(
      sanitizeSvg(`${ROOT}<!-- nota --><path d="M0 0" /></svg>`),
    ).not.toContain('nota');
  });

  it('rechaza elementos ejecutables o incrustados', () => {
    for (const content of [
      svg('<script>alert(1)</script>'),
      svg(
        '<foreignObject><body xmlns="http://www.w3.org/1999/xhtml" /></foreignObject>',
      ),
      svg('<image href="http://example.com/a.png" />'),
      svg('<style>rect { fill: red }</style>'),
      svg('<animate attributeName="href" />'),
      svg('<iframe src="http://example.com" />'),
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_UNSAFE');
    }
  });

  it('rechaza manejadores de eventos y atributos activos', () => {
    for (const content of [
      svg('<rect onclick="alert(1)" />'),
      svg('<rect onLoad="alert(1)" />'),
      svg('<rect src="http://example.com/a.png" />'),
      svg('<rect xml:base="http://example.com/" />'),
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_UNSAFE');
    }
  });

  it('rechaza referencias externas en href, url() y estilos', () => {
    for (const content of [
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1" height="1"><use xlink:href="http://example.com/x.svg#a" /></svg>',
      svg('<rect fill="url(http://example.com/pattern.svg#p)" />'),
      svg('<rect fill="url(#local)" style="fill:url(http://example.com/x)" />'),
      svg('<rect style="background:url(//example.com/x)" />'),
      svg('<rect fill="url(data:image/png;base64,AAAA)" />'),
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_UNSAFE');
    }
  });

  it('rechaza DOCTYPE, ENTITY, CDATA y entidades no predefinidas', () => {
    for (const content of [
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">&xxe;</svg>',
      `${ROOT}<![CDATA[<script>alert(1)</script>]]></svg>`,
      svg('<text>&#106;avascript:alert(1)</text>'),
      svg('<text>&#x6a;avascript:alert(1)</text>'),
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_UNSAFE');
    }
  });

  it('rechaza atributos sin comillas, valores con barra invertida y duplicados', () => {
    for (const content of [
      svg('<rect width=16 />'),
      svg('<rect fill="red" fill="blue" />'),
      svg('<path d="M0 0 L10\\10" />'),
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_UNSAFE');
    }
  });

  it('rechaza raíces que no son SVG y documentos truncados', () => {
    for (const content of [
      '<html xmlns="http://www.w3.org/1999/xhtml" />',
      '<svg xmlns="http://www.w3.org/2000/svg"><rect>',
      '<svg xmlns="http://www.w3.org/2000/svg"><rect /></svg><svg />',
    ]) {
      expectCode(() => sanitizeSvg(content), 'MAP_ASSET_SVG_INVALID');
    }
  });

  it('rechaza espacios de nombres desconocidos y procesamiento XML tardío', () => {
    expectCode(
      () =>
        sanitizeSvg(
          '<svg xmlns="http://www.w3.org/2000/svg" xmlns:evil="http://evil.example/" width="1" height="1" />',
        ),
      'MAP_ASSET_SVG_UNSAFE',
    );
    expectCode(
      () => sanitizeSvg(`${ROOT}<?xml-stylesheet href="http://x"?></svg>`),
      'MAP_ASSET_SVG_UNSAFE',
    );
  });
});

describe('normalizeMapAssetName', () => {
  it('recorta espacios y acepta el límite del contrato', () => {
    expect(normalizeMapAssetName('  Puerto Viejo  ')).toBe('Puerto Viejo');
    expect(normalizeMapAssetName('a'.repeat(120))).toBe('a'.repeat(120));
  });

  it('rechaza vacío, demasiado largo y caracteres de control', () => {
    for (const value of ['', '   ', 'a'.repeat(121), 'mal\u0000nombre', 3]) {
      expectCode(() => normalizeMapAssetName(value), 'MAP_ASSET_NAME_INVALID');
    }
  });
});

describe('normalizeMapAssetPivot', () => {
  it('acepta los bordes y valores intermedios', () => {
    expect(normalizeMapAssetPivot({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(normalizeMapAssetPivot({ x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
    expect(normalizeMapAssetPivot({ x: 0.25, y: 0.75 })).toEqual({
      x: 0.25,
      y: 0.75,
    });
  });

  it('rechaza fuera de rango, no finitos y formas que no son objeto', () => {
    for (const value of [
      { x: -0.01, y: 0 },
      { x: 0, y: 1.01 },
      { x: Number.NaN, y: 0 },
      { x: Number.POSITIVE_INFINITY, y: 0 },
      { x: '0.5', y: 0.5 },
      { x: 0.5 },
      null,
      [0.5, 0.5],
    ]) {
      expectCode(
        () => normalizeMapAssetPivot(value),
        'MAP_ASSET_PIVOT_INVALID',
      );
    }
  });
});
