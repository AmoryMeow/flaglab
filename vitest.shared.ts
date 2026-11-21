import { defineConfig } from 'vitest/config';

// Base Vitest config for every workspace. A workspace extends it with
// `mergeConfig(shared, defineConfig({ ... }))` in its own vitest.config.ts.
export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}'],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: { lines: 80, branches: 80 },
    },
  },
});
