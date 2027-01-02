import type { ColorRef } from './palette.ts';

/** A semantic colour: a primitive per theme. */
export type SemanticColor = { readonly light: ColorRef; readonly dark: ColorRef };

// Roles, not appearances: a component asks for `fg.muted`, never for a grey.
export const semanticColors = {
  'fg.default': { light: 'neutral.900', dark: 'neutral.100' },
  'fg.muted': { light: 'neutral.600', dark: 'neutral.400' },
  'fg.disabled': { light: 'neutral.400', dark: 'neutral.600' },
  'fg.accent': { light: 'indigo.600', dark: 'indigo.300' },
  'fg.on': { light: 'green.700', dark: 'green.300' },
  'fg.warning': { light: 'amber.800', dark: 'amber.300' },
  'fg.danger': { light: 'red.700', dark: 'red.300' },
  'fg.onAccent': { light: 'neutral.50', dark: 'neutral.950' },
  'fg.onDanger': { light: 'neutral.50', dark: 'neutral.950' },
  'fg.onProduction': { light: 'neutral.950', dark: 'neutral.950' },

  'bg.canvas': { light: 'neutral.50', dark: 'neutral.950' },
  'bg.surface': { light: 'neutral.50', dark: 'neutral.900' },
  'bg.subtle': { light: 'neutral.100', dark: 'neutral.850' },
  'bg.hover': { light: 'neutral.200', dark: 'neutral.800' },
  'bg.accent': { light: 'indigo.600', dark: 'indigo.300' },
  'bg.accentHover': { light: 'indigo.700', dark: 'indigo.200' },
  'bg.accentSubtle': { light: 'indigo.50', dark: 'indigo.950' },
  'bg.danger': { light: 'red.700', dark: 'red.300' },
  'bg.dangerHover': { light: 'red.800', dark: 'red.200' },
  'bg.production': { light: 'amber.400', dark: 'amber.400' },

  'border.default': { light: 'neutral.200', dark: 'neutral.800' },
  'border.control': { light: 'neutral.500', dark: 'neutral.400' },
  'border.focus': { light: 'indigo.600', dark: 'indigo.300' },

  'status.on': { light: 'green.600', dark: 'green.400' },
  'status.off': { light: 'neutral.500', dark: 'neutral.400' },
  'status.warning': { light: 'amber.600', dark: 'amber.400' },
  'status.danger': { light: 'red.600', dark: 'red.400' },
} as const satisfies Record<string, SemanticColor>;

export type SemanticColorName = keyof typeof semanticColors;

/**
 * The foreground and surface pairs components may use, with the contrast WCAG 2.2 AA asks of them:
 * 4.5 for text, 3 for control boundaries, focus rings, status dots and selected indicators.
 * Disabled text is exempt, so it has no pair.
 */
export const contrastPairs: readonly {
  readonly fg: SemanticColorName;
  readonly bg: SemanticColorName;
  readonly min: 3 | 4.5;
}[] = [
  ...(['bg.canvas', 'bg.surface', 'bg.subtle', 'bg.hover'] as const).flatMap((bg) => [
    { fg: 'fg.default', bg, min: 4.5 } as const,
    { fg: 'fg.muted', bg, min: 4.5 } as const,
    { fg: 'fg.accent', bg, min: 4.5 } as const,
    { fg: 'fg.on', bg, min: 4.5 } as const,
    { fg: 'fg.warning', bg, min: 4.5 } as const,
    { fg: 'fg.danger', bg, min: 4.5 } as const,
    { fg: 'border.control', bg, min: 3 } as const,
    { fg: 'border.focus', bg, min: 3 } as const,
    { fg: 'status.on', bg, min: 3 } as const,
    { fg: 'status.off', bg, min: 3 } as const,
    { fg: 'status.warning', bg, min: 3 } as const,
    { fg: 'status.danger', bg, min: 3 } as const,
    { fg: 'bg.accent', bg, min: 3 } as const,
  ]),
  // A selected row or item sits on bg.accentSubtle and keeps all of its content.
  ...(['fg.default', 'fg.muted', 'fg.accent', 'fg.on', 'fg.warning', 'fg.danger'] as const).map(
    (fg) => ({ fg, bg: 'bg.accentSubtle', min: 4.5 }) as const,
  ),
  ...(
    [
      'border.control',
      'border.focus',
      'status.on',
      'status.off',
      'status.warning',
      'status.danger',
      'bg.accent',
    ] as const
  ).map((fg) => ({ fg, bg: 'bg.accentSubtle', min: 3 }) as const),
  // A switch thumb on its track, on and off.
  { fg: 'bg.surface', bg: 'status.on', min: 3 },
  { fg: 'bg.surface', bg: 'status.off', min: 3 },
  { fg: 'fg.onAccent', bg: 'bg.accent', min: 4.5 },
  { fg: 'fg.onAccent', bg: 'bg.accentHover', min: 4.5 },
  { fg: 'fg.onDanger', bg: 'bg.danger', min: 4.5 },
  { fg: 'fg.onDanger', bg: 'bg.dangerHover', min: 4.5 },
  { fg: 'fg.onProduction', bg: 'bg.production', min: 4.5 },
];
