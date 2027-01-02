import { definePreset } from '@pandacss/dev';
import { palette } from './palette.ts';
import { semanticColors } from './semantic-colors.ts';

const colorTokens = Object.fromEntries(
  Object.entries(palette).map(([scale, shades]) => [
    scale,
    Object.fromEntries(Object.entries(shades).map(([shade, value]) => [shade, { value }])),
  ]),
);

const semanticColorTokens = Object.fromEntries(
  Object.entries(semanticColors).map(([name, { light, dark }]) => [
    name,
    { value: { base: `{colors.${light}}`, _dark: `{colors.${dark}}` } },
  ]),
);

const focusRing = {
  outlineWidth: '2px',
  outlineStyle: 'solid',
  outlineColor: 'border.focus',
  outlineOffset: '2px',
};

/**
 * The Flaglab design system. An app lists it as its only preset and adds the `ui` sources to its
 * `include`: it brings Panda's base utilities and scales, so the app needs no other preset.
 */
export const flaglabPreset = definePreset({
  name: 'flaglab',
  // By name, so Panda loads them itself: their types do not allow exactOptionalPropertyTypes.
  presets: ['@pandacss/preset-base', '@pandacss/preset-panda'],
  conditions: {
    extend: {
      // The theme is an attribute on <html>, so portalled overlays inherit it too.
      dark: '[data-theme=dark] &',
      light: ':root:not([data-theme=dark]) &',
    },
  },
  globalCss: {
    ':root': { colorScheme: 'light' },
    ':root[data-theme=dark]': { colorScheme: 'dark' },
    body: { bg: 'bg.canvas', color: 'fg.default', fontFamily: 'body', textStyle: 'body' },
    // One ring for every control, ui's and the app's own. react-aria marks keyboard focus with
    // data-focus-visible, because it moves focus itself in menus and grids.
    ':is(:focus-visible, [data-focus-visible])': focusRing,
    // A control whose label holds the focus, such as a switch, draws the ring on the part it marks.
    ':is(:focus-visible, [data-focus-visible]):has(> [data-focus-ring])': { outlineStyle: 'none' },
    ':is(:focus-visible, [data-focus-visible]) > [data-focus-ring]': focusRing,
    '@media (forced-colors: active)': {
      // Parts that keep their own colours there need the system's focus colour.
      ':is(:focus-visible, [data-focus-visible]) > [data-focus-ring]': {
        outlineColor: 'Highlight',
      },
    },
    '@media (prefers-reduced-motion: reduce)': {
      '*, ::before, ::after': {
        animationDuration: '0.01ms !important',
        animationIterationCount: '1 !important',
        transitionDuration: '0.01ms !important',
      },
    },
  },
  theme: {
    extend: {
      tokens: {
        colors: colorTokens,
        fonts: {
          body: {
            value:
              'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
          },
          mono: { value: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
        },
      },
      semanticTokens: {
        colors: semanticColorTokens,
        radii: {
          control: { value: '{radii.md}' },
          surface: { value: '{radii.lg}' },
        },
        shadows: {
          raised: {
            value: {
              base: '0 1px 2px rgb(15 17 20 / 0.08), 0 1px 3px rgb(15 17 20 / 0.06)',
              _dark: '0 1px 2px rgb(0 0 0 / 0.5)',
            },
          },
          overlay: {
            value: {
              base: '0 8px 24px rgb(15 17 20 / 0.16), 0 2px 6px rgb(15 17 20 / 0.08)',
              _dark: '0 8px 24px rgb(0 0 0 / 0.6)',
            },
          },
        },
        sizes: {
          // WCAG 2.2 target size: 24×24 CSS pixels at the least.
          target: { value: '1.5rem' },
          control: { value: '2rem' },
        },
      },
      textStyles: {
        body: { value: { fontSize: '0.875rem', lineHeight: '1.25rem', fontWeight: '400' } },
        small: { value: { fontSize: '0.75rem', lineHeight: '1rem', fontWeight: '400' } },
        label: { value: { fontSize: '0.875rem', lineHeight: '1.25rem', fontWeight: '500' } },
        code: { value: { fontFamily: 'mono', fontSize: '0.8125rem', lineHeight: '1.25rem' } },
        heading: {
          page: { value: { fontSize: '1.5rem', lineHeight: '2rem', fontWeight: '600' } },
          section: { value: { fontSize: '1.125rem', lineHeight: '1.75rem', fontWeight: '600' } },
        },
      },
    },
  },
});
