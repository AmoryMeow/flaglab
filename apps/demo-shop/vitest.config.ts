import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';
import vite from './vite.config.ts';

export default mergeConfig(
  mergeConfig(shared, vite),
  defineConfig({
    // The store's tests must not pick up a developer's .env.local, which holds a real key.
    envDir: false,
    test: {
      environment: 'jsdom',
      coverage: {
        exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.test-data.ts', 'src/main.tsx'],
      },
    },
  }),
);
