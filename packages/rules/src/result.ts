import type { Variant } from '#src/flag.js';
import type {
  FLAG_DISABLED,
  FLAG_NOT_FOUND,
  MALFORMED_FLAG,
  MISSING_BUCKETING_KEY,
  NO_RULE_MATCH,
  RULE_MATCH,
  UNSUPPORTED_FLAG_FORMAT,
  UNSUPPORTED_FORMAT_VERSION,
} from '#src/reasons.js';

export type ServedVariant = Variant<boolean> | Variant<string>;

export type EvaluationResult =
  | { readonly reason: typeof FLAG_DISABLED; readonly variant: ServedVariant }
  | {
      readonly reason: typeof RULE_MATCH;
      readonly variant: ServedVariant;
      readonly ruleId: string;
      /** Present when the rule's outcome is a rollout. */
      readonly bucket?: number;
    }
  | {
      readonly reason: typeof NO_RULE_MATCH;
      readonly variant: ServedVariant;
      /** Present when the default outcome is a rollout. */
      readonly bucket?: number;
    }
  | {
      readonly reason: typeof MISSING_BUCKETING_KEY;
      readonly variant: ServedVariant;
      /** Present when a rule matched; absent when the default outcome is the rollout. */
      readonly ruleId?: string;
    }
  | {
      readonly reason:
        | typeof FLAG_NOT_FOUND
        | typeof UNSUPPORTED_FLAG_FORMAT
        | typeof UNSUPPORTED_FORMAT_VERSION
        | typeof MALFORMED_FLAG;
    };

export type Reason = EvaluationResult['reason'];
