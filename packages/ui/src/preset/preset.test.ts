import { describe, expect, it } from 'vitest';
import { flaglabPreset } from './index.ts';
import { palette } from './palette.ts';
import { semanticColors } from './semantic-colors.ts';

describe('flaglabPreset', () => {
  it('brings Panda’s base utilities and scales, so an app needs no other preset', () => {
    expect(flaglabPreset.presets).toEqual(['@pandacss/preset-base', '@pandacss/preset-panda']);
  });

  it('switches to dark by data-theme on <html> and sets color-scheme to match', () => {
    expect(flaglabPreset.conditions.extend).toMatchObject({ dark: '[data-theme=dark] &' });
    expect(flaglabPreset.globalCss).toMatchObject({
      ':root': { colorScheme: 'light' },
      ':root[data-theme=dark]': { colorScheme: 'dark' },
    });
  });

  it('draws one focus ring for native and react-aria keyboard focus', () => {
    expect(flaglabPreset.globalCss).toMatchObject({
      ':is(:focus-visible, [data-focus-visible])': { outlineColor: 'border.focus' },
    });
  });

  it('moves the ring to the marked part when a label holds the focus', () => {
    expect(flaglabPreset.globalCss).toMatchObject({
      ':is(:focus-visible, [data-focus-visible]):has(> [data-focus-ring])': {
        outlineStyle: 'none',
      },
      ':is(:focus-visible, [data-focus-visible]) > [data-focus-ring]': {
        outlineColor: 'border.focus',
      },
      '@media (forced-colors: active)': {
        ':is(:focus-visible, [data-focus-visible]) > [data-focus-ring]': {
          outlineColor: 'Highlight',
        },
      },
    });
  });

  it('stops animations and transitions when the user asks for reduced motion', () => {
    expect(flaglabPreset.globalCss).toMatchObject({
      '@media (prefers-reduced-motion: reduce)': {
        '*, ::before, ::after': { transitionDuration: '0.01ms !important' },
      },
    });
  });

  it('declares every primitive and semantic colour with a value per theme', () => {
    const theme = flaglabPreset.theme.extend;

    expect(theme.tokens.colors).toMatchObject({
      indigo: { 600: { value: palette.indigo[600] } },
    });
    expect(Object.keys(theme.semanticTokens.colors)).toEqual(Object.keys(semanticColors));
    expect(theme.semanticTokens.colors).toMatchObject({
      'fg.default': { value: { base: '{colors.neutral.900}', _dark: '{colors.neutral.100}' } },
    });
  });
});
