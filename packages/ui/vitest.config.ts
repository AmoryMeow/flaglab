import { configDefaults, defineConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

export default defineConfig({
  ...shared,
  test: {
    ...shared.test,
    exclude: [...configDefaults.exclude, 'src/**/*.browser.test.tsx'],
    // Components are covered by their stories in a real browser: npm run test:browser.
    coverage: { ...shared.test?.coverage, include: ['src/preset/**/*.ts'] },
  },
});
