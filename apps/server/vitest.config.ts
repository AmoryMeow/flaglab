import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

// emitDecoratorMetadata emits `typeof X === "undefined" ? Object : X` for each injected class; the
// fallback never runs, so coverage would count one untakeable branch per class.
const METADATA_GUARD = /typeof ([\w$]+) === "undefined" \? Object : \1/g;

export default mergeConfig(
  shared,
  defineConfig({
    plugins: [
      {
        name: 'ignore-decorator-metadata-guard',
        enforce: 'post',
        transform(code: string) {
          const marked = code.replace(METADATA_GUARD, (guard) => `/* v8 ignore next */ ${guard}`);
          return marked === code ? undefined : { code: marked, map: null };
        },
      },
    ],
    test: {
      // Integration tests need Docker and run with vitest.integration.config.ts.
      exclude: [...configDefaults.exclude, 'src/**/*.int.test.ts'],
      coverage: {
        exclude: ['src/main.ts', 'src/db/migrate.ts', 'src/testing/**'],
        thresholds: { lines: 80, branches: 80 },
      },
    },
  }),
);
