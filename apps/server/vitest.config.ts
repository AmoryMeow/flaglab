import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../vitest.shared.ts';

// emitDecoratorMetadata compiles each injected parameter to `typeof X === "undefined" ? Object : X`.
// The fallback only runs for types that do not exist at runtime, so coverage would report one
// untakeable branch per injected class.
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
      coverage: {
        // main.ts only starts the server; the tests build the same application with createApp().
        exclude: ['src/main.ts'],
        thresholds: { lines: 80, branches: 80 },
      },
    },
  }),
);
