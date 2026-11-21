import { defineConfig } from 'vitest/config';

// Root config for editors and `npx vitest` from the root. Coverage thresholds
// are enforced by each workspace's own `test` script, run through Turborepo.
export default defineConfig({
  test: {
    projects: ['apps/*/vitest.config.ts', 'packages/*/vitest.config.ts'],
  },
});
