import type { EnvironmentConfig, UnsupportedFlagConfig } from '@flaglab/rules';
import { z } from 'zod';
import { flagConfigSchema } from '#src/flag.js';
import { FORMAT_VERSION } from '#src/format-version.js';
import { keySchema } from '#src/keys.js';

// Only `minFormatVersion` is checked: the rest of the flag may use features this version does not know.
export const unsupportedFlagConfigSchema = z
  .object({ minFormatVersion: z.int().min(FORMAT_VERSION + 1) })
  .readonly() satisfies z.ZodType<UnsupportedFlagConfig>;

export const environmentConfigSchema = z
  .object({
    formatVersion: z.int().min(1).max(FORMAT_VERSION),
    flags: z.record(keySchema, z.union([unsupportedFlagConfigSchema, flagConfigSchema])).readonly(),
  })
  .readonly() satisfies z.ZodType<EnvironmentConfig>;
