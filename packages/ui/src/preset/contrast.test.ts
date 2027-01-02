import { describe, expect, it } from 'vitest';
import { colorOf } from './palette.ts';
import { contrastPairs, semanticColors, type SemanticColorName } from './semantic-colors.ts';

type Theme = 'light' | 'dark';

function hex(name: SemanticColorName, theme: Theme): string {
  return colorOf(semanticColors[name][theme]);
}

// WCAG 2.2 relative luminance and contrast ratio.
function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const high = Math.max(luminance(a), luminance(b));
  const low = Math.min(luminance(a), luminance(b));
  return (high + 0.05) / (low + 0.05);
}

describe('contrast', () => {
  it('computes the WCAG ratio', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});

describe.each(['light', 'dark'] as const)('the %s theme', (theme) => {
  it.each(contrastPairs.map((pair) => [pair.fg, pair.bg, pair.min] as const))(
    '%s on %s reaches %s:1',
    (fg, bg, min) => {
      expect(contrast(hex(fg, theme), hex(bg, theme))).toBeGreaterThanOrEqual(min);
    },
  );
});

describe('colorOf', () => {
  it('finds a primitive by its path', () => {
    expect(colorOf('neutral.850')).toBe('#1f2329');
  });

  it('refuses a path outside the palette', () => {
    // @ts-expect-error: not a colour of the palette
    expect(() => colorOf('indigo.850')).toThrow('No colour indigo.850');
  });
});

describe('the pairs', () => {
  it('cover every semantic colour except disabled text', () => {
    const used = new Set<string>(contrastPairs.flatMap(({ fg, bg }) => [fg, bg]));
    const unused = Object.keys(semanticColors).filter((name) => !used.has(name));

    expect(unused).toEqual(['fg.disabled', 'border.default']);
  });
});
