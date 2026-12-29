import { z } from 'zod';
import { checkVariantList, checkVariants, type ReportIssue } from '#src/flag.js';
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
