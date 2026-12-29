import type { EnvironmentState, FlagConfig, FlagDefinition, Outcome, Rule } from '@flaglab/rules';
import { z } from 'zod';
import { conditionSchema } from '#src/check.js';
import { FORMAT_VERSION } from '#src/format-version.js';
import { keySchema } from '#src/keys.js';
import { outcomeSchema } from '#src/outcome.js';

const variantSchema = <Value extends z.ZodType>(value: Value) =>
  z.object({ key: keySchema, value }).readonly();

const booleanVariantsSchema = z.array(variantSchema(z.boolean())).readonly();
const stringVariantsSchema = z.array(variantSchema(z.string())).min(2).readonly();

export const ruleSchema = z
  .object({
    id: z.string().min(1),
    condition: conditionSchema,
    outcome: outcomeSchema,
  })
  .readonly() satisfies z.ZodType<Rule>;

const definitionFields = {
  key: keySchema,
  offVariant: keySchema,
  salt: z.string().min(1),
};

const stateFields = {
  enabled: z.boolean(),
  rules: z.array(ruleSchema).readonly(),
  defaultOutcome: outcomeSchema,
};

export const environmentStateSchema = z
  .object(stateFields)
  .readonly() satisfies z.ZodType<EnvironmentState>;

export const flagDefinitionSchema = z.discriminatedUnion('type', [
  z
    .object({ ...definitionFields, type: z.literal('boolean'), variants: booleanVariantsSchema })
    .readonly(),
  z
    .object({ ...definitionFields, type: z.literal('string'), variants: stringVariantsSchema })
    .readonly(),
]) satisfies z.ZodType<FlagDefinition>;

export const flagConfigSchema = z
  .discriminatedUnion('type', [
    z
      .object({
        ...definitionFields,
        ...stateFields,
        minFormatVersion: z.int().min(1).max(FORMAT_VERSION),
        type: z.literal('boolean'),
        variants: booleanVariantsSchema,
      })
      .readonly(),
    z
      .object({
        ...definitionFields,
        ...stateFields,
        minFormatVersion: z.int().min(1).max(FORMAT_VERSION),
        type: z.literal('string'),
        variants: stringVariantsSchema,
      })
      .readonly(),
  ])
  .superRefine(checkReferences) satisfies z.ZodType<FlagConfig>;

export function referencedVariants(outcome: Outcome): string[] {
  return outcome.kind === 'variant'
    ? [outcome.variant]
    : outcome.splits.map((split) => split.variant);
}

export type IssuePath = (string | number)[];
export type ReportIssue = (path: IssuePath, message: string) => void;

type VariantList = readonly { readonly key: string; readonly value: string | boolean }[];

export function checkVariantList(variants: VariantList, issue: ReportIssue): void {
  const keys = new Set<string>();
  const values = new Set<string | boolean>();
  for (const [index, variant] of variants.entries()) {
    if (keys.has(variant.key)) {
      issue(['variants', index, 'key'], `Variant key ${variant.key} is used twice`);
    }
    if (values.has(variant.value)) {
      issue(['variants', index, 'value'], `Variant value ${String(variant.value)} is used twice`);
    }
    keys.add(variant.key);
    values.add(variant.value);
  }
}

// Shared by the configuration and the requests that create or change a flag.
export function checkVariants(
  flag: { readonly type: string; readonly variants: VariantList; readonly offVariant: string },
  outcomes: readonly { readonly outcome: Outcome; readonly path: IssuePath }[],
  issue: ReportIssue,
): void {
  const declared = new Set(flag.variants.map((variant) => variant.key));
  checkVariantList(flag.variants, issue);

  const values = new Set(flag.variants.map((variant) => variant.value));
  if (flag.type === 'boolean' && (flag.variants.length !== 2 || values.size !== 2)) {
    issue(['variants'], 'A boolean flag has exactly two variants, true and false');
  }

  if (!declared.has(flag.offVariant)) {
    issue(['offVariant'], `Off variant ${flag.offVariant} is not declared`);
  }

  for (const { outcome, path } of outcomes) {
    for (const variant of referencedVariants(outcome)) {
      if (!declared.has(variant)) {
        issue(path, `Variant ${variant} is not declared`);
      }
    }
  }
}

// The schema checks each field; these checks need the whole flag.
function checkReferences(flag: FlagConfig, ctx: z.RefinementCtx<FlagConfig>): void {
  const issue: ReportIssue = (path, message) => {
    ctx.addIssue({ code: 'custom', path, message });
  };

  checkVariants(
    flag,
    [
      { outcome: flag.defaultOutcome, path: ['defaultOutcome'] },
      ...flag.rules.map((rule, index) => ({
        outcome: rule.outcome,
        path: ['rules', index, 'outcome'],
      })),
    ],
    issue,
  );

  const ids = new Set<string>();
  for (const [index, rule] of flag.rules.entries()) {
    if (ids.has(rule.id)) {
      issue(['rules', index, 'id'], `Rule id ${rule.id} is used twice`);
    }
    ids.add(rule.id);
  }
}
