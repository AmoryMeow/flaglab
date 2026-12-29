import { defaultClientConditions } from 'vite';
import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

export default mergeConfig(
  shared,
  defineConfig({
    // The React tests run in jsdom, which resolves imports like a browser bundle, not like Node.
    resolve: { conditions: ['@flaglab/source', ...defaultClientConditions] },
    test: {
      coverage: {
        exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.test-data.ts'],
        thresholds: { lines: 80, branches: 80 },
      },
    },
  }),
);
