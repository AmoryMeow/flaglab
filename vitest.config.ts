import { defineConfig } from 'vitest/config';

// Coverage thresholds live in each workspace's config, which its own `test`
// script uses; this root config only groups projects for editors and `npx vitest`.
export default defineConfig({
  test: {
    projects: [
      'apps/*/vitest.config.ts',
      'packages/*/vitest.config.ts',
      {
        test: {
          name: 'root',
          include: ['tests/**/*.test.ts'],
          exclude: ['tests/**/*.int.test.ts'],
        },
      },
    ],
  },
});
