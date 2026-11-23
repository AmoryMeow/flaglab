import type { Check } from '@flaglab/rules';
import { z } from 'zod';
import { attributeNameSchema } from '#src/keys.js';

export const checkSchema = z.discriminatedUnion('operator', [
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal(['equals', 'notEquals']),
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal(['in', 'notIn']),
      value: z.union([
        z.array(z.string()).min(1).readonly(),
        z.array(z.number()).min(1).readonly(),
      ]),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal(['contains', 'startsWith']),
      value: z.string().min(1),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal(['lt', 'lte', 'gt', 'gte']),
      value: z.number(),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal('has'),
      value: z.string(),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal('hasAny'),
      value: z.array(z.string()).min(1).readonly(),
    })
    .readonly(),
  z
    .object({
      attribute: attributeNameSchema,
      operator: z.literal(['exists', 'notExists']),
    })
    .readonly(),
]) satisfies z.ZodType<Check>;
export const conditionSchema = z.array(checkSchema).readonly();
