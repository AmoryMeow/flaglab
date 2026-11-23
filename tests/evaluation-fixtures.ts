import {
  FLAG_DISABLED,
  FLAG_NOT_FOUND,
  MALFORMED_FLAG,
  MISSING_BUCKETING_KEY,
  NO_RULE_MATCH,
  RULE_MATCH,
  UNSUPPORTED_FLAG_FORMAT,
  UNSUPPORTED_FORMAT_VERSION,
} from '@flaglab/rules';
import { z } from 'zod';

const jsonValue = z.json().meta({ id: 'JsonValue' });

const variant = z.strictObject({ key: z.string(), value: z.union([z.boolean(), z.string()]) });
const bucket = z.int().min(0).max(9999);

// One shape per row of the result table in ADR 0003.
const expected = z.discriminatedUnion('reason', [
  z.strictObject({
    reason: z.enum([
      UNSUPPORTED_FORMAT_VERSION,
      FLAG_NOT_FOUND,
      UNSUPPORTED_FLAG_FORMAT,
      MALFORMED_FLAG,
    ]),
  }),
  z.strictObject({ reason: z.literal(FLAG_DISABLED), variant }),
  z.strictObject({
    reason: z.literal(RULE_MATCH),
    variant,
    ruleId: z.string(),
    bucket: bucket.optional(),
  }),
  z.strictObject({ reason: z.literal(NO_RULE_MATCH), variant, bucket: bucket.optional() }),
  z.strictObject({
    reason: z.literal(MISSING_BUCKETING_KEY),
    variant,
    ruleId: z.string().optional(),
  }),
]);

// Flags are any JSON value, so that malformed flags can be written.
const configuration = z.strictObject({
  formatVersion: z.int().min(1),
  flags: z.record(z.string(), jsonValue),
});

const fixtureCase = z.strictObject({
  name: z.string().min(1),
  configuration: z.string(),
  flagKey: z.string(),
  context: z.record(z.string(), jsonValue),
  expected,
});

export const evaluationFixturesSchema = z.strictObject({
  $schema: z.string().optional(),
  description: z.string(),
  supportedFormatVersion: z.int().min(1),
  configurations: z.record(z.string(), configuration),
  cases: z.array(fixtureCase).min(1),
});

export type EvaluationFixtures = z.infer<typeof evaluationFixturesSchema>;
