import { bucket } from '#src/bucket.js';
import type { EnvironmentConfig, FlagConfig } from '#src/config.js';
import type { Context } from '#src/context.js';
import { FORMAT_VERSION } from '#src/format-version.js';
import { matches } from '#src/match.js';
import type { BucketingKey, Outcome, Split } from '#src/outcome.js';
import {
  FLAG_DISABLED,
  FLAG_NOT_FOUND,
  MALFORMED_FLAG,
  MISSING_BUCKETING_KEY,
  NO_RULE_MATCH,
  RULE_MATCH,
  UNSUPPORTED_FLAG_FORMAT,
  UNSUPPORTED_FORMAT_VERSION,
} from '#src/reasons.js';
import type { EvaluationResult, ServedVariant } from '#src/result.js';
import { isWellFormed } from '#src/well-formed.js';

function readBucketingKey(context: Context, key: BucketingKey): string | undefined {
  if (!Object.hasOwn(context, key)) {
    return undefined;
  }
  const value: unknown = context[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function findVariant(flag: FlagConfig, key: string): ServedVariant {
  for (const variant of flag.variants) {
    if (variant.key === key) {
      // Other fields of the variant are not part of the result (ADR 0003). The two identical
      // branches let TypeScript narrow the value to Variant<boolean> or Variant<string>.
      const { value } = variant;
      return typeof value === 'boolean' ? { key, value } : { key, value };
    }
  }
  throw new Error(`Variant ${key} is not declared; isWellFormed() should have caught it`);
}

export function selectSplit(splits: readonly Split[], value: number): Split {
  let end = 0;
  for (const split of splits) {
    end += split.weight;

    if (value < end) return split;
  }
  throw new Error('Weights do not cover the bucket; isWellFormed() should have caught it');
}

function resolveOutcome(
  flag: FlagConfig,
  outcome: Outcome,
  context: Context,
): { variant: ServedVariant; bucket?: number } | undefined {
  if (outcome.kind === 'variant') {
    return { variant: findVariant(flag, outcome.variant) };
  }

  const subjectId = readBucketingKey(context, outcome.bucketingKey);
  if (subjectId === undefined) {
    return undefined;
  }

  const value = bucket(outcome.salt ?? flag.salt, subjectId);
  return { variant: findVariant(flag, selectSplit(outcome.splits, value).variant), bucket: value };
}

export function evaluateFlag(flag: FlagConfig, context: Context): EvaluationResult {
  if (!isWellFormed(flag)) {
    return { reason: MALFORMED_FLAG };
  }

  if (!flag.enabled) {
    return { reason: FLAG_DISABLED, variant: findVariant(flag, flag.offVariant) };
  }

  for (const rule of flag.rules) {
    const allChecksMatch = rule.condition.every((check) => matches(check, context));
    if (!allChecksMatch) {
      continue;
    }
    const resolved = resolveOutcome(flag, rule.outcome, context);
    if (resolved === undefined) {
      return {
        reason: MISSING_BUCKETING_KEY,
        variant: findVariant(flag, flag.offVariant),
        ruleId: rule.id,
      };
    }
    return resolved.bucket === undefined
      ? { reason: RULE_MATCH, variant: resolved.variant, ruleId: rule.id }
      : { reason: RULE_MATCH, variant: resolved.variant, ruleId: rule.id, bucket: resolved.bucket };
  }

  const resolved = resolveOutcome(flag, flag.defaultOutcome, context);
  if (resolved === undefined) {
    return { reason: MISSING_BUCKETING_KEY, variant: findVariant(flag, flag.offVariant) };
  }
  return resolved.bucket === undefined
    ? { reason: NO_RULE_MATCH, variant: resolved.variant }
    : { reason: NO_RULE_MATCH, variant: resolved.variant, bucket: resolved.bucket };
}

/** Evaluates one flag of an environment's configuration (ADR 0003, "Order of checks"). */
export function evaluate(
  config: EnvironmentConfig,
  flagKey: string,
  context: Context,
): EvaluationResult {
  if (config.formatVersion > FORMAT_VERSION) {
    return { reason: UNSUPPORTED_FORMAT_VERSION };
  }
  if (!Object.hasOwn(config.flags, flagKey)) {
    return { reason: FLAG_NOT_FOUND };
  }
  const flag: unknown = config.flags[flagKey];
  if (typeof flag !== 'object' || flag === null) {
    return { reason: MALFORMED_FLAG };
  }
  if (
    'minFormatVersion' in flag &&
    typeof flag.minFormatVersion === 'number' &&
    Number.isInteger(flag.minFormatVersion) &&
    flag.minFormatVersion > FORMAT_VERSION
  ) {
    return { reason: UNSUPPORTED_FLAG_FORMAT };
  }
  if (!isWellFormed(flag) || flag.key !== flagKey) {
    return { reason: MALFORMED_FLAG };
  }
  return evaluateFlag(flag, context);
}
