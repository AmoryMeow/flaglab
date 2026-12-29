import { defineConfig } from 'vitest/config';

// Root integration tests run the built server and SDK; the server's global setup starts
// PostgreSQL and Valkey and migrates a template database.
export default defineConfig({
  test: {
    include: ['tests/**/*.int.test.ts'],
    globalSetup: ['apps/server/src/testing/integration/global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
