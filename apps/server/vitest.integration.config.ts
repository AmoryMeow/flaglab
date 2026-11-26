import { defineConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

// Not merged with vitest.shared.ts: mergeConfig would add its include list and coverage with thresholds.
export default defineConfig({
  ssr: shared.ssr ?? {},
  test: {
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/testing/integration/global-setup.ts'],
    setupFiles: ['src/testing/integration/per-file.ts'],
    testTimeout: 30_000,
  },
});
