import type { Check } from '@flaglab/rules';
import { z } from 'zod';
import { attributeNameSchema } from '#src/keys.js';

// Server policy for saved rules (ADR 0001): the format itself has no limits.
export const MAX_CHECK_VALUES = 1000;
export const MAX_CHECK_VALUE_LENGTH = 256;

// The configuration drops fields it does not know; a request rejects them and has limits.
function checkOptions(request: boolean) {
  const object = request ? z.strictObject : z.object;
  // PostgreSQL cannot store U+0000 or an unpaired surrogate in jsonb.
  const text = request
    ? z
        .string()
        .max(MAX_CHECK_VALUE_LENGTH)
        .refine(
          (value) => !value.includes('\0') && value.isWellFormed(),
          'Must not contain U+0000 or an unpaired surrogate',
        )
    : z.string();
  const list = <Item extends z.ZodType>(item: Item) =>
    request ? z.array(item).min(1).max(MAX_CHECK_VALUES) : z.array(item).min(1);

  return [
    object({
      attribute: attributeNameSchema,
      operator: z.literal(['equals', 'notEquals']),
      value: z.union([text, z.number(), z.boolean()]),
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal(['in', 'notIn']),
      value: z.union([list(text).readonly(), list(z.number()).readonly()]),
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal(['contains', 'startsWith']),
      value: text.min(1),
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal(['lt', 'lte', 'gt', 'gte']),
      value: z.number(),
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal('has'),
      value: text,
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal('hasAny'),
      value: list(text).readonly(),
    }),
    object({
      attribute: attributeNameSchema,
      operator: z.literal(['exists', 'notExists']),
    }),
  ] as const;
}

const [equality, membership, text, comparison, has, hasAny, existence] = checkOptions(false);

export const checkSchema = z.discriminatedUnion('operator', [
  equality.readonly(),
  membership.readonly(),
  text.readonly(),
  comparison.readonly(),
  has.readonly(),
  hasAny.readonly(),
  existence.readonly(),
]) satisfies z.ZodType<Check>;

export const conditionSchema = z.array(checkSchema).readonly();

export const checkRequestSchema = z.discriminatedUnion(
  'operator',
  checkOptions(true),
) satisfies z.ZodType<Check>;
