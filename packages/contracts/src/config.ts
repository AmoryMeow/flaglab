import type { EnvironmentConfig, UnsupportedFlagConfig } from '@flaglab/rules';
import { z } from 'zod';
import { flagConfigSchema } from '#src/flag.js';
import { FORMAT_VERSION } from '#src/format-version.js';
import { keySchema } from '#src/keys.js';

// Only `minFormatVersion` is checked: the rest of the flag may use features this version does not know.
export const unsupportedFlagConfigSchema = z
  .object({ minFormatVersion: z.int().min(FORMAT_VERSION + 1) })
  .readonly() satisfies z.ZodType<UnsupportedFlagConfig>;

const configFields = {
  formatVersion: z.int().min(1).max(FORMAT_VERSION),
  flags: z.record(keySchema, z.union([unsupportedFlagConfigSchema, flagConfigSchema])).readonly(),
};

// A flag of a newer format keeps only minFormatVersion here, so its key is not compared (ADR 0004).
function checkFlagKeys(
  { flags }: { flags: z.output<typeof configFields.flags> },
  ctx: z.RefinementCtx,
): void {
  for (const [key, flag] of Object.entries(flags)) {
    if ('key' in flag && flag.key !== key) {
      ctx.addIssue({
        code: 'custom',
        path: ['flags', key, 'key'],
        message: `The flag key ${flag.key} differs from its key in flags`,
      });
    }
  }
}

export const environmentConfigSchema = z
  .object(configFields)
  .superRefine(checkFlagKeys)
  .readonly() satisfies z.ZodType<EnvironmentConfig>;

/** What `GET /api/v1/sdk/config` answers: the configuration plus the environment revision. */
export const sdkConfigSchema = z
  .object({
    ...configFields,
    revision: z
      .int()
      .min(0)
      .meta({ description: 'Grows with every change to the configuration of the environment.' }),
  })
  .superRefine(checkFlagKeys)
  .readonly()
  .meta({ id: 'SdkConfig' });
