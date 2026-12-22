import { describe, expect, it } from 'vitest';

import type { WritingPaperSize } from '@/shared/writing/paper';
import {
  WRITING_PAPER_DIMENSIONS,
  WRITING_PAPER_ORIENTATION_DEFAULT,
  WRITING_PAPER_ORIENTATIONS,
  WRITING_PAPER_SIZE_DEFAULT,
  WRITING_PAPER_SIZES,
  isWritingPaperOrientation,
  isWritingPaperSize,
  normalizeWritingPaperSize,
  writingPaperDimensions,
  writingPaperHeightMm,
  writingPaperPageSizeCss,
  writingPaperWidthMm,
} from '@/shared/writing/paper';

interface PaperSizeCase {
  readonly size: WritingPaperSize;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly portraitCss: string;
  readonly landscapeCss: string;
}

const PAPER_SIZES: readonly PaperSizeCase[] = [
  {
    size: 'a4',
    widthMm: 210,
    heightMm: 297,
    portraitCss: '210mm 297mm',
    landscapeCss: '297mm 210mm',
  },
  {
    size: 'a5',
    widthMm: 148,
    heightMm: 210,
    portraitCss: '148mm 210mm',
    landscapeCss: '210mm 148mm',
  },
  {
    size: 'letter',
    widthMm: 215.9,
    heightMm: 279.4,
    portraitCss: '215.9mm 279.4mm',
    landscapeCss: '279.4mm 215.9mm',
  },
];

describe('tamaños y orientaciones admitidos', () => {
  it('ofrece A4, A5 y Carta, y vertical antes que horizontal', () => {
    expect(WRITING_PAPER_SIZES).toEqual(['a4', 'a5', 'letter']);
    expect(WRITING_PAPER_ORIENTATIONS).toEqual(['portrait', 'landscape']);
  });

  it('usa A4 vertical como valor por defecto', () => {
    expect(WRITING_PAPER_SIZE_DEFAULT).toBe('a4');
    expect(WRITING_PAPER_ORIENTATION_DEFAULT).toBe('portrait');
  });

  it('declara las dimensiones verticales de cada tamaño en milímetros', () => {
    for (const { size, widthMm, heightMm } of PAPER_SIZES) {
      expect(WRITING_PAPER_DIMENSIONS[size]).toEqual({ widthMm, heightMm });
    }
  });
});

describe('dimensiones de la hoja', () => {
  it('usa la orientación vertical cuando no se indica ninguna', () => {
    for (const { size, widthMm, heightMm } of PAPER_SIZES) {
      expect(writingPaperDimensions(size)).toEqual({ widthMm, heightMm });
      expect(writingPaperWidthMm(size)).toBe(widthMm);
      expect(writingPaperHeightMm(size)).toBe(heightMm);
    }
  });

  it('trata "portrait" igual que la orientación por defecto', () => {
    for (const { size, widthMm, heightMm } of PAPER_SIZES) {
      expect(writingPaperDimensions(size, 'portrait')).toEqual({
        widthMm,
        heightMm,
      });
      expect(writingPaperWidthMm(size, 'portrait')).toBe(widthMm);
      expect(writingPaperHeightMm(size, 'portrait')).toBe(heightMm);
    }
  });

  it('intercambia ancho y alto en horizontal para cada tamaño', () => {
    for (const { size, widthMm, heightMm } of PAPER_SIZES) {
      expect(writingPaperDimensions(size, 'landscape')).toEqual({
        widthMm: heightMm,
        heightMm: widthMm,
      });
      expect(writingPaperWidthMm(size, 'landscape')).toBe(heightMm);
      expect(writingPaperHeightMm(size, 'landscape')).toBe(widthMm);
    }
  });

  it('cae en A4 cuando el tamaño no es válido en tiempo de ejecución', () => {
    const invalid = 'a3' as unknown as WritingPaperSize;

    expect(writingPaperDimensions(invalid)).toEqual({
      widthMm: 210,
      heightMm: 297,
    });
    expect(writingPaperDimensions(invalid, 'landscape')).toEqual({
      widthMm: 297,
      heightMm: 210,
    });
    expect(writingPaperWidthMm(invalid)).toBe(210);
    expect(writingPaperHeightMm(invalid)).toBe(297);
    expect(writingPaperPageSizeCss(invalid)).toBe('210mm 297mm');
    expect(() => writingPaperDimensions(invalid)).not.toThrow();
  });
});

describe('validación de valores', () => {
  const unknownValues: readonly unknown[] = [
    null,
    undefined,
    '',
    'a3',
    'A4',
    'Portrait',
    42,
    0,
    {},
    [],
    true,
  ];

  it('reconoce solo los tamaños y orientaciones admitidos', () => {
    for (const size of WRITING_PAPER_SIZES) {
      expect(isWritingPaperSize(size)).toBe(true);
    }

    for (const orientation of WRITING_PAPER_ORIENTATIONS) {
      expect(isWritingPaperOrientation(orientation)).toBe(true);
    }

    for (const value of unknownValues) {
      expect(isWritingPaperSize(value)).toBe(false);
      expect(isWritingPaperOrientation(value)).toBe(false);
    }
  });

  it('normaliza cualquier valor desconocido a A4', () => {
    for (const value of unknownValues) {
      expect(normalizeWritingPaperSize(value)).toBe('a4');
    }
  });

  it('conserva los tamaños válidos al normalizar', () => {
    for (const size of WRITING_PAPER_SIZES) {
      expect(normalizeWritingPaperSize(size)).toBe(size);
    }
  });
});

describe('determinismo y datos base inmutables', () => {
  it('congela las listas, las dimensiones base y las de cada tamaño', () => {
    expect(Object.isFrozen(WRITING_PAPER_SIZES)).toBe(true);
    expect(Object.isFrozen(WRITING_PAPER_ORIENTATIONS)).toBe(true);
    expect(Object.isFrozen(WRITING_PAPER_DIMENSIONS)).toBe(true);

    for (const size of WRITING_PAPER_SIZES) {
      expect(Object.isFrozen(WRITING_PAPER_DIMENSIONS[size])).toBe(true);
    }
  });

  it('devuelve siempre los mismos valores para la misma entrada', () => {
    for (const { size } of PAPER_SIZES) {
      expect(writingPaperDimensions(size, 'landscape')).toEqual(
        writingPaperDimensions(size, 'landscape'),
      );
      expect(writingPaperPageSizeCss(size, 'landscape')).toBe(
        writingPaperPageSizeCss(size, 'landscape'),
      );
      expect(writingPaperWidthMm(size, 'portrait')).toBe(
        writingPaperWidthMm(size, 'portrait'),
      );
    }
  });

  it('no altera las dimensiones base al pedir la hoja en horizontal', () => {
    const before = { ...WRITING_PAPER_DIMENSIONS.a4 };

    writingPaperDimensions('a4', 'landscape');
    writingPaperWidthMm('a4', 'landscape');
    writingPaperHeightMm('a4', 'landscape');
    writingPaperPageSizeCss('a4', 'landscape');

    expect(WRITING_PAPER_DIMENSIONS.a4).toEqual(before);
    expect(WRITING_PAPER_DIMENSIONS.a4).toEqual({
      widthMm: 210,
      heightMm: 297,
    });
  });
});

describe('tamaño de página CSS', () => {
  it('formatea A4, A5 y Carta en vertical y en horizontal', () => {
    for (const { size, portraitCss, landscapeCss } of PAPER_SIZES) {
      expect(writingPaperPageSizeCss(size)).toBe(portraitCss);
      expect(writingPaperPageSizeCss(size, 'portrait')).toBe(portraitCss);
      expect(writingPaperPageSizeCss(size, 'landscape')).toBe(landscapeCss);
    }
  });
});
