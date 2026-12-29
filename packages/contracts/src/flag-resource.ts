import { z } from 'zod';
import { checkRequestSchema } from '#src/check.js';
import { checkVariantList, checkVariants, type ReportIssue, ruleSchema } from '#src/flag.js';
import { keySchema } from '#src/keys.js';
import { outcomeRequestSchema, outcomeSchema } from '#src/outcome.js';
import { environmentKeySchema, nameSchema } from '#src/project.js';

// The server gives every boolean flag these variants. Their keys are `true` and `false`, not `on`
// and `off`, so that an off variant never reads as "off variant: on".
export const BOOLEAN_FLAG_VARIANTS = [
  { key: 'true', value: true },
  { key: 'false', value: false },
] as const;

const descriptionSchema = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .regex(
    /^[\t\n\r\P{Cc}]*$/u,
    'Control characters other than tabs and line breaks are not allowed',
  );

// Variant values are part of the public client configuration and of every SDK payload.
const MAX_STRING_VARIANTS = 20;
const MAX_VARIANT_VALUE_LENGTH = 1024;

const stringVariantsSchema = z
  .array(z.strictObject({ key: keySchema, value: z.string().max(MAX_VARIANT_VALUE_LENGTH) }))
  .min(2)
  .max(MAX_STRING_VARIANTS);

const ownerSchema = nameSchema.meta({ description: 'A free-form owner until teams exist.' });

const commonCreateFields = {
  key: keySchema,
  name: nameSchema,
  description: z.exactOptional(descriptionSchema),
  owner: z.exactOptional(ownerSchema),
};

const createBooleanFlagSchema = z
  .strictObject({
    ...commonCreateFields,
    type: z.literal('boolean'),
    offVariant: z.enum(['true', 'false']).default('false'),
    defaultOutcome: outcomeRequestSchema.default({ kind: 'variant', variant: 'true' }),
  })
  .superRefine((flag, ctx) => {
    checkVariants(
      { ...flag, variants: BOOLEAN_FLAG_VARIANTS },
      [{ outcome: flag.defaultOutcome, path: ['defaultOutcome'] }],
      reportTo(ctx),
    );
  });

const createStringFlagSchema = z
  .strictObject({
    ...commonCreateFields,
    type: z.literal('string'),
    variants: stringVariantsSchema,
    offVariant: keySchema,
    defaultOutcome: outcomeRequestSchema,
  })
  .superRefine((flag, ctx) => {
    checkVariants(
      flag,
      [{ outcome: flag.defaultOutcome, path: ['defaultOutcome'] }],
      reportTo(ctx),
    );
  });

function reportTo(ctx: z.RefinementCtx): ReportIssue {
  return (path, message) => {
    ctx.addIssue({ code: 'custom', path, message });
  };
}

export const updateFlagSchema = z
  .strictObject({
    name: z.exactOptional(nameSchema),
    description: z.exactOptional(descriptionSchema.nullable()),
    owner: z.exactOptional(ownerSchema.nullable()),
    variants: z.exactOptional(
      stringVariantsSchema.meta({
        description:
          'The whole new list, for a string flag only. A variant that is the off variant or is used by an environment cannot be removed.',
      }),
    ),
    offVariant: z.exactOptional(keySchema),
  })
  .refine((body) => Object.keys(body).length > 0, 'Nothing to change')
  .superRefine((body, ctx) => {
    if (body.variants !== undefined) {
      checkVariantList(body.variants, reportTo(ctx));
    }
  })
  .meta({
    id: 'UpdateFlag',
    description:
      'Fields left out keep their value, and null clears the description or the owner. The key and the type cannot be changed.',
  });

export const createFlagSchema = z
  .discriminatedUnion('type', [createBooleanFlagSchema, createStringFlagSchema])
  .meta({
    id: 'CreateFlag',
    description:
      'Every environment starts disabled with the default outcome. A boolean flag gets the variants `true` and `false`.',
  });

const OPEN_VALUE = 'New values may be added; clients handle a value they do not know.';

export const flagSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    owner: z.string().nullable(),
    type: z.string().meta({ description: `boolean or string. ${OPEN_VALUE}` }),
    source: z.string().meta({ description: `code or admin. ${OPEN_VALUE}` }),
    variants: z.array(
      z.object({
        key: z.string(),
        value: z.unknown().meta({
          description: `A value of the flag type. New flag types may bring new kinds of values.`,
        }),
      }),
    ),
    offVariant: z.string(),
    archivedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    environments: z.array(
      z.object({
        key: z.string(),
        enabled: z.boolean(),
        killedAt: z.iso.datetime().nullable(),
        defaultOutcome: outcomeSchema,
        version: z.int().meta({ description: 'The latest published version in this environment.' }),
        rules: z
          .array(ruleSchema)
          .meta({ description: 'Evaluated in order; the first match wins.' }),
      }),
    ),
  })
  .meta({ id: 'Flag' });

export const listFlagsQuerySchema = z.strictObject({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((search) => (search === '' ? undefined : search))
    .meta({ description: 'A part of the key or the name, in any case.' }),
  archived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((archived) => archived === 'true'),
  source: z.exactOptional(z.enum(['code', 'admin'])),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.exactOptional(
    z.string().max(200).meta({ description: 'The nextCursor of the previous page.' }),
  ),
});

export const flagListSchema = z
  .object({
    items: z.array(
      z
        .object({
          key: z.string(),
          name: z.string(),
          owner: z.string().nullable(),
          type: z.string().meta({ description: `boolean or string. ${OPEN_VALUE}` }),
          source: z.string().meta({ description: `code or admin. ${OPEN_VALUE}` }),
          archivedAt: z.iso.datetime().nullable(),
          createdAt: z.iso.datetime(),
          environments: z.array(
            z.object({
              key: z.string(),
              enabled: z.boolean(),
              killedAt: z.iso.datetime().nullable(),
            }),
          ),
        })
        .meta({ id: 'FlagListItem' }),
    ),
    nextCursor: z.exactOptional(z.string().meta({ description: 'Absent on the last page.' })),
  })
  .meta({ id: 'FlagList', description: 'Flags ordered by key.' });

export const killFlagSchema = z
  .xor([
    z.strictObject({ environments: z.array(environmentKeySchema).min(1) }),
    z.strictObject({ allEnvironments: z.literal(true) }),
  ])
  .meta({
    id: 'KillFlag',
    description:
      'Name either environments or allEnvironments. The flag is turned off where it is on, and the time of the kill is kept until it is turned on again.',
  });

// Server policy for saved rules (ADR 0001): the format itself has no limits.
export const MAX_RULES = 200;
export const MAX_CHECKS_PER_RULE = 20;

const ruleRequestSchema = z
  .strictObject({
    id: z.exactOptional(
      z
        .string()
        .min(1)
        .max(64)
        .meta({ description: 'The id of a rule the flag keeps. Left out for a new rule.' }),
    ),
    condition: z.array(checkRequestSchema).max(MAX_CHECKS_PER_RULE),
    outcome: outcomeRequestSchema,
  })
  .meta({ id: 'RuleRequest' });

export const updateTargetingSchema = z
  .strictObject({
    baseVersion: z
      .int()
      .min(1)
      .meta({ description: 'The version the change is based on. It must be the current one.' }),
    rules: z.array(ruleRequestSchema).max(MAX_RULES),
    defaultOutcome: outcomeRequestSchema,
  })
  .superRefine((body, ctx) => {
    const ids = new Set<string>();
    for (const [index, rule] of body.rules.entries()) {
      if (rule.id !== undefined) {
        if (ids.has(rule.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['rules', index, 'id'],
            message: `Rule id ${rule.id} is used twice`,
          });
        }
        ids.add(rule.id);
      }
    }
  })
  .meta({
    id: 'UpdateTargeting',
    description:
      'Replaces the rules and the default outcome of the flag in one environment and publishes them as a new version. The server assigns ids to new rules.',
  });

export const listVersionsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.exactOptional(
    z.string().max(200).meta({ description: 'The nextCursor of the previous page.' }),
  ),
});

export const flagVersionListSchema = z
  .object({
    items: z.array(
      z
        .object({
          version: z.int(),
          publishedAt: z.iso.datetime(),
          change: z.string().meta({
            description: `create, enable, disable, kill, variants, unarchive, targeting, rollback or salt. ${OPEN_VALUE}`,
          }),
          restoredVersion: z
            .int()
            .nullable()
            .meta({ description: 'The version a rollback restored; null for other changes.' }),
          content: z
            .object({
              key: z.string(),
              type: z.string().meta({ description: `boolean or string. ${OPEN_VALUE}` }),
              variants: z.array(z.object({ key: z.string(), value: z.unknown() })),
              offVariant: z.string(),
              enabled: z.boolean(),
              rules: z.array(ruleSchema),
              defaultOutcome: outcomeSchema,
              minFormatVersion: z.int(),
            })
            .meta({
              description: 'The configuration SDKs received in this version, without the salt.',
            }),
        })
        .meta({ id: 'FlagVersion' }),
    ),
    nextCursor: z.exactOptional(z.string().meta({ description: 'Absent on the last page.' })),
  })
  .meta({
    id: 'FlagVersionList',
    description: 'Versions of a flag in one environment, newest first.',
  });

export const rollbackSchema = z
  .strictObject({
    baseVersion: z
      .int()
      .min(1)
      .meta({ description: 'The version the rollback is based on. It must be the current one.' }),
  })
  .meta({
    id: 'Rollback',
    description:
      'Publishes the rules and the default outcome of an earlier version as a new version. The on/off state, the variants, the off variant and the salt stay as they are.',
  });
