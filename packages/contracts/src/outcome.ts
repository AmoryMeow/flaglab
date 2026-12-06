import type { Outcome } from '@flaglab/rules';
import { z } from 'zod';
import { keySchema } from '#src/keys.js';

const TOTAL_WEIGHT = 10_000;

const splitFields = { variant: keySchema, weight: z.int().min(0).max(TOTAL_WEIGHT) };
const fixedFields = { kind: z.literal('variant'), variant: keySchema };
const rolloutFields = {
  kind: z.literal('rollout'),
  bucketingKey: z.enum(['userId', 'accountId', 'deviceId']),
};

function checkSplits(
  rollout: { readonly splits: readonly { readonly variant: string; readonly weight: number }[] },
  ctx: z.RefinementCtx,
): void {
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
}

export const outcomeSchema = z.discriminatedUnion('kind', [
  z.object(fixedFields).readonly(),
  z
    .object({
      ...rolloutFields,
      salt: z.exactOptional(z.string().min(1)),
      splits: z.array(z.object(splitFields).readonly()).min(1).readonly(),
    })
    .readonly()
    .superRefine(checkSplits),
]) satisfies z.ZodType<Outcome>;

// The rollout salt is reserved for experiments (ADR 0001), so a request cannot set it yet.
export const outcomeRequestSchema = z
  .discriminatedUnion('kind', [
    z.strictObject(fixedFields),
    z
      .strictObject({ ...rolloutFields, splits: z.array(z.strictObject(splitFields)).min(1) })
      .superRefine(checkSplits),
  ])
  .meta({ id: 'OutcomeRequest' }) satisfies z.ZodType<Outcome>;
