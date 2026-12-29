import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

export default mergeConfig(
  shared,
  defineConfig({
    test: {
      coverage: {
        exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.test-data.ts'],
        thresholds: { lines: 80, branches: 80 },
      },
    },
  }),
);
