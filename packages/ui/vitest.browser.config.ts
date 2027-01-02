import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config';

const configDir = fileURLToPath(new URL('.storybook', import.meta.url));

// A new object per project: Vitest writes each project's name into its instances.
function chromium(provider = playwright()) {
  return { enabled: true, headless: true, provider, instances: [{ browser: 'chromium' as const }] };
}

// One project per theme: each runs every story, its play function and axe in a real Chromium.
function storiesIn(theme: 'light' | 'dark'): TestProjectInlineConfiguration {
  return {
    extends: true,
    plugins: [storybookTest({ configDir, initialGlobals: { theme } })],
    test: {
      name: `stories (${theme})`,
      browser: chromium(),
    },
  };
}

// What play functions cannot do: their events are synthetic, so CSS :hover never matches.
const components: TestProjectInlineConfiguration = {
  extends: true,
  test: {
    name: 'components',
    include: ['src/**/*.browser.test.tsx'],
    exclude: ['src/**/*.forced-colors.browser.test.tsx'],
    setupFiles: ['./.storybook/browser-setup.ts'],
    // With reduced motion the preset turns transitions off, so colours are final when read.
    browser: chromium(playwright({ contextOptions: { reducedMotion: 'reduce' } })),
  },
};

// Windows High Contrast and similar modes replace every colour, so state must survive that.
const forcedColors: TestProjectInlineConfiguration = {
  extends: true,
  test: {
    name: 'forced colors',
    include: ['src/**/*.forced-colors.browser.test.tsx'],
    setupFiles: ['./.storybook/browser-setup.ts'],
    browser: chromium(
      playwright({ contextOptions: { forcedColors: 'active', reducedMotion: 'reduce' } }),
    ),
  },
};

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^styled-system\//,
        replacement: fileURLToPath(new URL('styled-system/', import.meta.url)),
      },
    ],
  },
  test: {
    projects: [storiesIn('light'), storiesIn('dark'), components, forcedColors],
    // The components' coverage: the unit run covers only the preset.
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/preset/**', 'src/**/*.stories.tsx', 'src/**/*.test.{ts,tsx}'],
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: 'coverage/browser',
      thresholds: { lines: 80, branches: 80 },
    },
  },
});
