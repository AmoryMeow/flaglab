import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';
import vite from './vite.config.ts';

export default mergeConfig(
  mergeConfig(shared, vite),
  defineConfig({
    // The store's tests must not pick up a developer's .env.local, which holds a real key.
    envDir: false,
    test: {
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      environment: 'jsdom',
      coverage: {
        include: ['src/**/*.{ts,tsx}', 'scripts/**/*.ts'],
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/**/*.test-data.ts',
          'scripts/**/*.test.ts',
          'src/main.tsx',
        ],
      },
    },
  }),
);
