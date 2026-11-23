import type { Outcome } from '@flaglab/rules';
import { z } from 'zod';
import { keySchema } from '#src/keys.js';

const TOTAL_WEIGHT = 10_000;

const splitSchema = z
  .object({ variant: keySchema, weight: z.int().min(0).max(TOTAL_WEIGHT) })
  .readonly();

const fixedOutcomeSchema = z.object({ kind: z.literal('variant'), variant: keySchema }).readonly();

const rolloutOutcomeSchema = z
  .object({
    kind: z.literal('rollout'),
    bucketingKey: z.enum(['userId', 'accountId', 'deviceId']),
    salt: z.exactOptional(z.string().min(1)),
    splits: z.array(splitSchema).min(1).readonly(),
  })
  .readonly()
  .superRefine((rollout, ctx) => {
    const total = rollout.splits.reduce((sum, split) => sum + split.weight, 0);
    if (total !== TOTAL_WEIGHT) {
      ctx.addIssue({
        code: 'custom',
        path: ['splits'],
        message: `Weights sum to ${String(total)}, not ${String(TOTAL_WEIGHT)}`,
      });
    }
    const seen = new Set<string>();
    for (const [index, split] of rollout.splits.entries()) {
      if (seen.has(split.variant)) {
        ctx.addIssue({
          code: 'custom',
          path: ['splits', index, 'variant'],
          message: `Variant ${split.variant} is listed twice`,
        });
      }
      seen.add(split.variant);
    }
  });

export const outcomeSchema = z.discriminatedUnion('kind', [
  fixedOutcomeSchema,
  rolloutOutcomeSchema,
]) satisfies z.ZodType<Outcome>;
