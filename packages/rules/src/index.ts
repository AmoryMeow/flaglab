export { bucket, BUCKET_COUNT, BUCKETING_ALGORITHM } from '#src/bucket.js';
export type { Check, Condition, Operator } from '#src/condition.js';
export type { EnvironmentConfig, FlagConfig, UnsupportedFlagConfig } from '#src/config.js';
export type { AttributeValue, Context } from '#src/context.js';
export type {
  Environment,
  EnvironmentState,
  FlagDefinition,
  FlagType,
  Rule,
  Variant,
} from '#src/flag.js';
export { evaluate, evaluateFlag } from '#src/evaluate.js';
export { FORMAT_VERSION } from '#src/format-version.js';
export {
  FLAG_DISABLED,
  FLAG_NOT_FOUND,
  MALFORMED_FLAG,
  MISSING_BUCKETING_KEY,
  NO_RULE_MATCH,
  RULE_MATCH,
  UNSUPPORTED_FLAG_FORMAT,
  UNSUPPORTED_FORMAT_VERSION,
} from '#src/reasons.js';
export type { EvaluationResult, Reason, ServedVariant } from '#src/result.js';
export { minFormatVersion } from '#src/min-format-version.js';
export type { BucketingKey, FixedOutcome, Outcome, RolloutOutcome, Split } from '#src/outcome.js';
