// Fixtures are written at their real paths in a temporary directory, so the `files`
// globs of .oxlintrc.json match workspaces that do not exist yet.
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Case = {
  // Unique per case: all fixtures share one directory.
  readonly file: string;
  readonly code: string;
  readonly forbidden: boolean;
};

const cases: readonly Case[] = [
  { file: 'packages/rules/src/relative.ts', code: "import { x } from './x.js';", forbidden: false },
  {
    file: 'packages/rules/src/nested.ts',
    code: "import { x } from './sub/x.js';",
    forbidden: false,
  },
  {
    file: 'packages/rules/src/subpath.ts',
    code: "import { x } from '#src/deep/x.js';",
    forbidden: false,
  },
  {
    file: 'packages/rules/src/node.ts',
    code: "import { readFileSync } from 'node:fs';",
    forbidden: true,
  },
  { file: 'packages/rules/src/npm.ts', code: "import { z } from 'zod';", forbidden: true },
  {
    file: 'packages/rules/src/contracts.ts',
    code: "import type { Schema } from '@flaglab/contracts';",
    forbidden: true,
  },
  { file: 'packages/rules/src/vitest.ts', code: "import { it } from 'vitest';", forbidden: true },
  {
    file: 'packages/rules/src/property.test.ts',
    code: "import * as fc from 'fast-check';",
    forbidden: false,
  },
  {
    file: 'packages/stats/src/fixture.test.ts',
    code: "import { readFileSync } from 'node:fs';",
    forbidden: false,
  },
  {
    file: 'packages/rules/src/npm.test.ts',
    code: "import { z } from 'zod';",
    forbidden: true,
  },
  {
    file: 'packages/rules/src/smoke.test.ts',
    code: "import { it } from 'vitest';",
    forbidden: false,
  },
  {
    file: 'packages/stats/src/node.ts',
    code: "import { randomUUID } from 'node:crypto';",
    forbidden: true,
  },
  {
    file: 'packages/stats/src/rules.ts',
    code: "import { evaluate } from '@flaglab/rules';",
    forbidden: true,
  },
  { file: 'packages/contracts/src/zod.ts', code: "import { z } from 'zod';", forbidden: false },
  {
    file: 'packages/contracts/src/rules-type.ts',
    code: "import type { Rule } from '@flaglab/rules';",
    forbidden: false,
  },
  {
    file: 'packages/contracts/src/rules-value.ts',
    code: "import { evaluate } from '@flaglab/rules';",
    forbidden: true,
  },
  {
    file: 'packages/contracts/src/rules-inline-type.ts',
    code: "import { type Rule } from '@flaglab/rules';",
    forbidden: true,
  },
  {
    file: 'packages/contracts/src/server.ts',
    code: "import { x } from '@flaglab/server';",
    forbidden: true,
  },
  {
    file: 'packages/contracts/src/envelope.ts',
    code: "import { z } from 'zod/mini';",
    forbidden: true,
  },

  {
    file: 'packages/sdk-js/src/rules.ts',
    code: "import { evaluate } from '@flaglab/rules';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/contracts.ts',
    code: "import { x } from '@flaglab/contracts';",
    forbidden: true,
  },
  {
    file: 'packages/sdk-js/src/contracts-type.ts',
    code: "import type { X } from '@flaglab/contracts';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/envelope.ts',
    code: "import { parseEnvelope } from '@flaglab/contracts/envelope';",
    forbidden: false,
  },
  { file: 'packages/sdk-js/src/ui.ts', code: "import { x } from '@flaglab/ui';", forbidden: true },
  { file: 'packages/sdk-js/src/zod.ts', code: "import { z } from 'zod';", forbidden: true },
  {
    file: 'packages/sdk-js/src/zod-mini.ts',
    code: "import { z } from 'zod/mini';",
    forbidden: true,
  },
  {
    file: 'packages/sdk-js/src/property.test.ts',
    code: "import * as fc from 'fast-check';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/hooks.ts',
    code: "import { useState } from 'react';",
    forbidden: true,
  },
  {
    file: 'packages/sdk-js/src/react/hooks.ts',
    code: "import { useState } from 'react';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/react/runtime.ts',
    code: "import { jsx } from 'react/jsx-runtime';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/react/dom.ts',
    code: "import { createRoot } from 'react-dom/client';",
    forbidden: true,
  },
  { file: 'packages/sdk-js/src/react/zod.ts', code: "import { z } from 'zod';", forbidden: true },
  {
    file: 'packages/sdk-js/src/react/contracts.ts',
    code: "import { sdkConfigSchema } from '@flaglab/contracts';",
    forbidden: true,
  },
  {
    file: 'packages/sdk-js/src/react/hooks.test.ts',
    code: "import { render } from '@testing-library/react';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/react/server.test.ts',
    code: "import { renderToString } from 'react-dom/server';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/client.test.ts',
    code: "import { render } from '@testing-library/react';",
    forbidden: true,
  },
  { file: 'packages/ui/src/react.ts', code: "import { useState } from 'react';", forbidden: false },
  { file: 'packages/ui/src/sdk.ts', code: "import { x } from '@flaglab/sdk-js';", forbidden: true },
  {
    file: 'packages/ui/src/aria.ts',
    code: "import { Button } from 'react-aria-components';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/styles.ts',
    code: "import { css } from 'styled-system/css';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/own.ts',
    code: "import { x } from './button.js';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/dom.ts',
    code: "import { createPortal } from 'react-dom';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/subpath.ts',
    code: "import { x } from '#src/components/button.js';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/testing.ts',
    code: "import { render } from '@testing-library/react';",
    forbidden: true,
  },
  {
    file: 'packages/ui/src/preset/base.ts',
    code: "import presetBase from '@pandacss/preset-base';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/addon.stories.tsx',
    code: "import { a11y } from '@storybook/addon-a11y/preview';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/npm.ts',
    code: "import { clsx } from 'clsx';",
    forbidden: true,
  },
  {
    file: 'packages/ui/src/panda.ts',
    code: "import { defineRecipe } from '@pandacss/dev';",
    forbidden: true,
  },
  {
    file: 'packages/ui/src/vitest.ts',
    code: "import { it } from 'vitest';",
    forbidden: true,
  },
  {
    file: 'packages/ui/src/preset/panda.ts',
    code: "import { definePreset } from '@pandacss/dev';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/preset/react.ts',
    code: "import { useState } from 'react';",
    forbidden: true,
  },
  {
    file: 'packages/ui/src/button.stories.tsx',
    code: "import type { Meta } from '@storybook/react-vite';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/button.test.tsx',
    code: "import { expect } from 'storybook/test';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/node.test.ts',
    code: "import { readFile } from 'node:fs/promises';",
    forbidden: false,
  },
  {
    file: 'packages/ui/src/npm.test.ts',
    code: "import { clsx } from 'clsx';",
    forbidden: true,
  },

  {
    file: 'packages/cli/src/contracts.ts',
    code: "import { x } from '@flaglab/contracts';",
    forbidden: false,
  },
  {
    file: 'packages/cli/src/server.ts',
    code: "import { x } from '@flaglab/server';",
    forbidden: true,
  },
  { file: 'apps/admin/src/ui.ts', code: "import { x } from '@flaglab/ui';", forbidden: false },
  {
    file: 'apps/admin/src/stats.ts',
    code: "import { x } from '@flaglab/stats';",
    forbidden: false,
  },
  {
    file: 'apps/admin/src/server.ts',
    code: "import { x } from '@flaglab/server';",
    forbidden: true,
  },

  {
    file: 'apps/server/src/rules.ts',
    code: "import { evaluate } from '@flaglab/rules';",
    forbidden: false,
  },
  {
    file: 'apps/server/src/admin.ts',
    code: "import { x } from '@flaglab/admin';",
    forbidden: true,
  },

  {
    file: 'apps/demo-shop/src/sdk.ts',
    code: "import { x } from '@flaglab/sdk-js';",
    forbidden: false,
  },
  {
    file: 'apps/demo-shop/src/contracts.ts',
    code: "import { x } from '@flaglab/contracts';",
    forbidden: true,
  },
  {
    file: 'apps/demo-shop/src/react.ts',
    code: "import { useFlag } from '@flaglab/sdk-js/react';",
    forbidden: false,
  },
  {
    file: 'apps/demo-shop/scripts/contracts.ts',
    code: "import { x } from '@flaglab/contracts';",
    forbidden: true,
  },

  {
    file: 'apps/simulator/src/sdk.ts',
    code: "import { x } from '@flaglab/sdk-js';",
    forbidden: false,
  },
  {
    file: 'apps/simulator/src/rules.ts',
    code: "import { evaluate } from '@flaglab/rules';",
    forbidden: true,
  },
  { file: 'apps/server/src/deep/parent.ts', code: "import { x } from '../x.js';", forbidden: true },
  {
    file: 'apps/server/src/db/schema/subpath.ts',
    code: "import { x } from '#src/config/env.js';",
    forbidden: true,
  },
  {
    file: 'apps/server/src/db/schema/admin.ts',
    code: "import { x } from '@flaglab/admin';",
    forbidden: true,
  },
  {
    file: 'apps/server/src/db/schema/relative.ts',
    code: "import { x } from './x.js';",
    forbidden: false,
  },
  {
    file: 'apps/server/src/db/subpath.ts',
    code: "import { x } from '#src/config/env.js';",
    forbidden: false,
  },
  {
    file: 'packages/sdk-js/src/deep/parent.ts',
    code: "import { x } from '../x.js';",
    forbidden: true,
  },
  {
    file: 'packages/rules/vitest.config.ts',
    code: "import shared from '../../vitest.shared.ts';",
    forbidden: false,
  },
];

const BOUNDARY_RULES: ReadonlySet<string> = new Set([
  'eslint(no-restricted-imports)',
  'import(no-relative-parent-imports)',
  'typescript(no-import-type-side-effects)',
]);

const root = fileURLToPath(new URL('..', import.meta.url));
const oxlint = join(root, 'node_modules', '.bin', 'oxlint');
const run = promisify(execFile);

type Diagnostic = { readonly code: string; readonly filename: string };

function toDiagnostic(value: unknown): Diagnostic {
  if (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    'filename' in value &&
    typeof value.code === 'string' &&
    typeof value.filename === 'string'
  ) {
    return { code: value.code, filename: value.filename };
  }
  throw new Error(`Unexpected oxlint diagnostic: ${JSON.stringify(value)}`);
}

function parseReport(json: string): Diagnostic[] {
  const report: unknown = JSON.parse(json);
  if (typeof report !== 'object' || report === null || !('diagnostics' in report)) {
    throw new Error('Unexpected oxlint output');
  }
  const { diagnostics } = report;
  if (!Array.isArray(diagnostics)) {
    throw new Error('Unexpected oxlint output');
  }
  return diagnostics.map((d: unknown) => toDiagnostic(d));
}

async function lint(cwd: string): Promise<string> {
  try {
    return (await run(oxlint, ['--format=json', '.'], { cwd })).stdout;
  } catch (error) {
    // oxlint exits with code 1 when it reports errors; the report is on stdout.
    if (error instanceof Error && 'stdout' in error && typeof error.stdout === 'string') {
      return error.stdout;
    }
    throw error;
  }
}

describe('package boundaries', () => {
  let dir = '';
  let reported: readonly Diagnostic[] = [];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'flaglab-boundaries-'));
    await copyFile(join(root, '.oxlintrc.json'), join(dir, '.oxlintrc.json'));
    for (const { file, code } of cases) {
      await mkdir(dirname(join(dir, file)), { recursive: true });
      await writeFile(join(dir, file), `${code}\n`);
    }
    reported = parseReport(await lint(dir)).filter((d) => BOUNDARY_RULES.has(d.code));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each(cases)('$file: $code', ({ file, forbidden }) => {
    const codes = reported.filter((d) => d.filename === file).map((d) => d.code);
    // `codes` is in the checked value so that a failure shows which rules reported.
    expect({ reported: codes.length > 0, codes }).toMatchObject({ reported: forbidden });
  });
});
